import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memory } from "../../src/adapters/memory";
import { useAuthState } from "../../src/core/auth-state";
import { BaileysAuthError } from "../../src/core/errors";
import type { StorageAdapter, WriteBatch } from "../../src/core/types";

const hasCode = (code: BaileysAuthError["code"]) => (error: unknown) =>
    error instanceof BaileysAuthError && error.code === code;

/** Wraps the memory adapter to count calls and inject failures. */
const instrumented = (overrides: Partial<StorageAdapter> = {}) => {
    const base = memory();
    const calls = { init: 0, get: 0, write: [] as WriteBatch[] };
    const adapter: StorageAdapter = {
        ...base,
        init: async () => {
            calls.init++;
            await base.init();
        },
        get: async (...args) => {
            calls.get++;
            return base.get(...args);
        },
        write: async (session, batch) => {
            calls.write.push(batch);
            return base.write(session, batch);
        },
        ...overrides,
    };
    return { adapter, calls };
};

describe("useAuthState", () => {
    it("creates fresh credentials when the session has none", async () => {
        const { state } = await useAuthState(memory(), { session: "fresh" });
        assert.equal(typeof state.creds.registrationId, "number");
        assert.equal(state.creds.registered, false);
        assert.ok(state.creds.noiseKey.public.length > 0);
    });

    it("does not persist credentials until saveCreds is called", async () => {
        const adapter = memory();
        const first = await useAuthState(adapter, { session: "s" });
        const second = await useAuthState(adapter, { session: "s" });
        assert.notDeepEqual(
            Buffer.from(second.state.creds.noiseKey.public),
            Buffer.from(first.state.creds.noiseKey.public),
        );
    });

    it("saves the live credentials object, including later mutations", async () => {
        const adapter = memory();
        const first = await useAuthState(adapter, { session: "s" });
        first.state.creds.registered = true;
        first.state.creds.platform = "android";
        await first.saveCreds();

        const reopened = await useAuthState(adapter, { session: "s" });
        assert.equal(reopened.state.creds.registered, true);
        assert.equal(reopened.state.creds.platform, "android");
    });

    it("keeps sessions on one adapter isolated", async () => {
        const adapter = memory();
        const a = await useAuthState(adapter, { session: "a" });
        const b = await useAuthState(adapter, { session: "b" });
        await a.state.keys.set({ "lid-mapping": { "1": "a@lid" } });
        await b.state.keys.set({ "lid-mapping": { "1": "b@lid" } });

        assert.deepEqual(await a.state.keys.get("lid-mapping", ["1"]), { "1": "a@lid" });
        assert.deepEqual(await b.state.keys.get("lid-mapping", ["1"]), { "1": "b@lid" });
    });

    it("initializes a shared adapter once, even for concurrent sessions", async () => {
        const { adapter, calls } = instrumented();
        await Promise.all([
            useAuthState(adapter, { session: "a" }),
            useAuthState(adapter, { session: "b" }),
            useAuthState(adapter, { session: "c" }),
        ]);
        await useAuthState(adapter, { session: "d" });
        assert.equal(calls.init, 1);
    });

    it("retries initialization after a failure", async () => {
        let attempts = 0;
        const { adapter } = instrumented({
            init: async () => {
                attempts++;
                if (attempts === 1) {
                    throw new Error("database not ready");
                }
            },
        });

        await assert.rejects(useAuthState(adapter, { session: "s" }), hasCode("ADAPTER_FAILURE"));
        await useAuthState(adapter, { session: "s" });
        assert.equal(attempts, 2);
    });

    it("skips the adapter for empty reads and writes", async () => {
        const { adapter, calls } = instrumented();
        const { state } = await useAuthState(adapter, { session: "s" });
        const readsAfterCreds = calls.get;

        assert.deepEqual(await state.keys.get("session", []), {});
        await state.keys.set({});
        await state.keys.set({ session: {} });

        assert.equal(calls.get, readsAfterCreds);
        assert.equal(calls.write.length, 0);
    });

    it("de-duplicates ids and reads each type with one adapter call", async () => {
        const { adapter, calls } = instrumented();
        const { state } = await useAuthState(adapter, { session: "s" });
        await state.keys.set({ session: { a: Uint8Array.from([1]), b: Uint8Array.from([2]) } });
        const readsBefore = calls.get;

        const result = await state.keys.get("session", ["a", "a", "b", "missing"]);
        assert.deepEqual(Object.keys(result).sort(), ["a", "b"]);
        assert.equal(calls.get, readsBefore + 1);
    });

    it("sends a multi-type set as one atomic write, turning null values into deletes", async () => {
        const { adapter, calls } = instrumented();
        const { state } = await useAuthState(adapter, { session: "s" });

        await state.keys.set({
            session: { keep: Uint8Array.from([1]), drop: null },
            "identity-key": { "user.0": Uint8Array.from([2]) },
        });

        assert.equal(calls.write.length, 1);
        const [batch] = calls.write;
        assert.deepEqual(batch!.upsert.map(({ type, id }) => `${type}/${id}`).sort(), [
            "identity-key/user.0",
            "session/keep",
        ]);
        assert.deepEqual(batch!.delete, [{ type: "session", id: "drop" }]);
    });

    it("keys.clear removes signal keys but keeps the credentials", async () => {
        const adapter = memory();
        const auth = await useAuthState(adapter, { session: "s" });
        await auth.saveCreds();
        await auth.state.keys.set({ "lid-mapping": { "1": "x@lid" } });

        await auth.state.keys.clear();

        assert.deepEqual(await auth.state.keys.get("lid-mapping", ["1"]), {});
        const reopened = await useAuthState(adapter, { session: "s" });
        assert.equal(reopened.state.creds.registrationId, auth.state.creds.registrationId);
    });

    it("clear removes the whole session, credentials included", async () => {
        const adapter = memory();
        const auth = await useAuthState(adapter, { session: "s" });
        await auth.saveCreds();
        await auth.state.keys.set({ "lid-mapping": { "1": "x@lid" } });

        await auth.clear();

        assert.deepEqual(await auth.state.keys.get("lid-mapping", ["1"]), {});
        const reopened = await useAuthState(adapter, { session: "s" });
        assert.notEqual(
            Buffer.from(reopened.state.creds.noiseKey.public).toString("hex"),
            Buffer.from(auth.state.creds.noiseKey.public).toString("hex"),
        );
    });

    it("lists ids and decoded values of one type", async () => {
        const { state } = await useAuthState(memory(), { session: "s" });
        await state.keys.set({ "device-list": { a: ["0"], b: ["0", "1"] }, "lid-mapping": { c: "c@lid" } });

        const ids: string[] = [];
        for await (const id of state.keys.listIds("device-list")) {
            ids.push(id);
        }
        const entries: [string, string[]][] = [];
        for await (const [id, value] of state.keys.list("device-list")) {
            entries.push([id, value]);
        }

        assert.deepEqual(ids.sort(), ["a", "b"]);
        assert.deepEqual(entries.sort(), [
            ["a", ["0"]],
            ["b", ["0", "1"]],
        ]);
    });

    it("wraps driver errors as ADAPTER_FAILURE and keeps the cause", async () => {
        const cause = new Error("connection reset");
        const { adapter } = instrumented();
        const { state } = await useAuthState(adapter, { session: "s" });
        adapter.write = async () => {
            throw cause;
        };

        await assert.rejects(state.keys.set({ session: { a: Uint8Array.from([1]) } }), (error) => {
            assert.ok(error instanceof BaileysAuthError);
            assert.equal(error.code, "ADAPTER_FAILURE");
            assert.equal(error.cause, cause);
            assert.match(error.message, /memory adapter failed to write keys/);
            return true;
        });
    });

    it("wraps errors raised while iterating a listing", async () => {
        const { adapter } = instrumented();
        const { state } = await useAuthState(adapter, { session: "s" });
        adapter.listIds = () => ({
            [Symbol.asyncIterator]: () => ({
                next: async () => {
                    throw new Error("cursor lost");
                },
            }),
        });

        await assert.rejects(async () => {
            for await (const id of state.keys.listIds("session")) {
                assert.fail(`unexpected id ${id}`);
            }
        }, hasCode("ADAPTER_FAILURE"));
    });

    it("passes CLOSED errors through unchanged", async () => {
        const adapter = memory();
        const { state } = await useAuthState(adapter, { session: "s" });
        await adapter.close();
        await assert.rejects(state.keys.get("session", ["a"]), hasCode("CLOSED"));
    });

    it("rejects invalid sessions and adapters with INVALID_OPTION", async () => {
        await assert.rejects(useAuthState(memory(), { session: "" }), hasCode("INVALID_OPTION"));
        // @ts-expect-error -- session is required
        await assert.rejects(useAuthState(memory(), {}), hasCode("INVALID_OPTION"));
        // @ts-expect-error -- options are required
        await assert.rejects(useAuthState(memory()), hasCode("INVALID_OPTION"));
        await assert.rejects(
            useAuthState({ name: "broken" } as unknown as StorageAdapter, { session: "s" }),
            (error) => hasCode("INVALID_OPTION")(error) && /missing: init, get, write/.test((error as Error).message),
        );
    });

    it("logs writes through the optional logger", async () => {
        const messages: string[] = [];
        const logger = {
            trace: (_: unknown, msg?: string) => messages.push(`trace:${msg}`),
            debug: (_: unknown, msg?: string) => messages.push(`debug:${msg}`),
            warn: (_: unknown, msg?: string) => messages.push(`warn:${msg}`),
        };
        const { state } = await useAuthState(memory(), { session: "s", logger });
        await state.keys.set({ "lid-mapping": { "1": "x@lid" } });
        await state.keys.clear();
        assert.deepEqual(messages, ["trace:writing keys", "debug:clearing signal keys"]);
    });
});
