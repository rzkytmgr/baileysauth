import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { useAuthState } from "../core/auth-state";
import { BaileysAuthError } from "../core/errors";
import { CREDS_ID, CREDS_TYPE, type StorageAdapter, type StoredRecord } from "../core/types";

export type AdapterFactory = () => StorageAdapter | Promise<StorageAdapter>;

const collect = async <T>(iterable: AsyncIterable<T>): Promise<T[]> => {
    const items: T[] = [];
    for await (const item of iterable) {
        items.push(item);
    }
    return items;
};

const record = (id: string, value: string, type: StoredRecord["type"] = "session"): StoredRecord => ({
    type,
    id,
    value,
});

const isClosedError = (error: unknown) => error instanceof BaileysAuthError && error.code === "CLOSED";

/**
 * The factory is called once per test and must return a fresh, not yet initialized adapter.
 * Each test uses its own random session, so a shared database is fine.
 */
export const runAdapterConformance = (name: string, createAdapter: AdapterFactory): void => {
    describe(`${name} adapter conformance`, () => {
        let adapter: StorageAdapter;
        let session: string;

        beforeEach(async () => {
            adapter = await createAdapter();
            await adapter.init();
            session = `conformance-${randomUUID()}`;
        });

        afterEach(async () => {
            await adapter.close();
        });

        it("init can be called again", async () => {
            await adapter.init();
            await adapter.init();
        });

        it("get returns an empty map when nothing is stored", async () => {
            const rows = await adapter.get(session, "session", ["missing-1", "missing-2"]);
            assert.equal(rows.size, 0);
        });

        it("write then get round-trips values and omits missing ids", async () => {
            await adapter.write(session, { upsert: [record("a", "1"), record("b", "2")], delete: [] });
            const rows = await adapter.get(session, "session", ["a", "b", "missing"]);
            assert.deepEqual(Object.fromEntries(rows), { a: "1", b: "2" });
        });

        it("upsert overwrites an existing value", async () => {
            await adapter.write(session, { upsert: [record("a", "old")], delete: [] });
            await adapter.write(session, { upsert: [record("a", "new")], delete: [] });
            const rows = await adapter.get(session, "session", ["a"]);
            assert.equal(rows.get("a"), "new");
        });

        it("delete removes records and ignores missing ones", async () => {
            await adapter.write(session, { upsert: [record("a", "1"), record("b", "2")], delete: [] });
            await adapter.write(session, {
                upsert: [],
                delete: [
                    { type: "session", id: "a" },
                    { type: "session", id: "never-stored" },
                ],
            });
            const rows = await adapter.get(session, "session", ["a", "b"]);
            assert.deepEqual(Object.fromEntries(rows), { b: "2" });
        });

        it("upserts and deletes of one batch are applied together", async () => {
            await adapter.write(session, { upsert: [record("old", "1")], delete: [] });
            await adapter.write(session, { upsert: [record("new", "2")], delete: [{ type: "session", id: "old" }] });
            const rows = await adapter.get(session, "session", ["old", "new"]);
            assert.deepEqual(Object.fromEntries(rows), { new: "2" });
        });

        it("keeps the same id apart across record types", async () => {
            await adapter.write(session, {
                upsert: [record("same", "session-value"), record("same", "pre-key-value", "pre-key")],
                delete: [],
            });
            assert.equal((await adapter.get(session, "session", ["same"])).get("same"), "session-value");
            assert.equal((await adapter.get(session, "pre-key", ["same"])).get("same"), "pre-key-value");
        });

        it("isolates sessions", async () => {
            const other = `${session}-other`;
            await adapter.write(session, { upsert: [record("a", "mine")], delete: [] });
            await adapter.write(other, { upsert: [record("a", "theirs")], delete: [] });
            assert.equal((await adapter.get(session, "session", ["a"])).get("a"), "mine");
            assert.equal((await adapter.get(other, "session", ["a"])).get("a"), "theirs");
            await adapter.clear(other);
        });

        it("listIds and list are scoped to the session and type", async () => {
            const other = `${session}-other`;
            await adapter.write(session, {
                upsert: [record("a", "1"), record("b", "2"), record("c", "3", "pre-key")],
                delete: [],
            });
            await adapter.write(other, { upsert: [record("z", "9")], delete: [] });

            assert.deepEqual((await collect(adapter.listIds(session, "session"))).sort(), ["a", "b"]);
            assert.deepEqual(
                (await collect(adapter.list(session, "session"))).map(([id, value]) => [id, value]).sort(),
                [
                    ["a", "1"],
                    ["b", "2"],
                ],
            );
            await adapter.clear(other);
        });

        it("clear removes only the given session and keeps preserved types", async () => {
            const other = `${session}-other`;
            await adapter.write(session, {
                upsert: [record("a", "1"), record(CREDS_ID, "{}", CREDS_TYPE)],
                delete: [],
            });
            await adapter.write(other, { upsert: [record("a", "theirs")], delete: [] });

            await adapter.clear(session, { preserveTypes: [CREDS_TYPE] });
            assert.equal((await adapter.get(session, "session", ["a"])).size, 0);
            assert.equal((await adapter.get(session, CREDS_TYPE, [CREDS_ID])).size, 1);

            await adapter.clear(session);
            assert.equal((await adapter.get(session, CREDS_TYPE, [CREDS_ID])).size, 0);
            assert.equal((await adapter.get(other, "session", ["a"])).get("a"), "theirs");
            await adapter.clear(other);
        });

        it("handles large batches", async () => {
            const upsert = Array.from({ length: 1500 }, (_, index) => record(`id-${index}`, `value-${index}`));
            await adapter.write(session, { upsert, delete: [] });
            const rows = await adapter.get(
                session,
                "session",
                upsert.map((item) => item.id),
            );
            assert.equal(rows.size, upsert.length);
            assert.equal(rows.get("id-1499"), "value-1499");

            await adapter.write(session, { upsert: [], delete: upsert.map(({ type, id }) => ({ type, id })) });
            assert.equal((await collect(adapter.listIds(session, "session"))).length, 0);
        });

        it("stores unusual ids and large unicode values unchanged", async () => {
            const ids = ["user@s.whatsapp.net:1.0", "group@g.us::sender@lid::3", "a+b/c==", "quote'\"`", "ünïcødé ✓"];
            const large = "x".repeat(200_000) + "✓";
            await adapter.write(session, {
                upsert: ids.map((id) => record(id, `value of ${id}`)).concat(record("large", large)),
                delete: [],
            });
            const rows = await adapter.get(session, "session", [...ids, "large"]);
            for (const id of ids) {
                assert.equal(rows.get(id), `value of ${id}`);
            }
            assert.equal(rows.get("large"), large);
        });

        it("round-trips every signal key type through useAuthState", async () => {
            const { state } = await useAuthState(adapter, { session });
            const bytes = Uint8Array.from([0, 1, 2, 254, 255]);

            await state.keys.set({
                "pre-key": { 1: { public: bytes, private: bytes } },
                session: { "user.0": bytes },
                "sender-key": { "group::user::0": bytes },
                "sender-key-memory": { group: { "user@s.whatsapp.net": true } },
                "app-state-sync-key": { AAAA: { keyData: bytes, timestamp: 1700000000 } },
                "lid-mapping": { "123": "456@lid" },
                "device-list": { user: ["0", "1"] },
                tctoken: { user: { token: Buffer.from(bytes), timestamp: "1700000000" } },
                "identity-key": { "user.0": bytes },
                "message-secret": { "chat:sender:id": { secret: bytes, timestampS: 1700000000 } },
            });

            const preKey = (await state.keys.get("pre-key", ["1"]))["1"];
            assert.deepEqual(Buffer.from(preKey!.public), Buffer.from(bytes));
            const secret = (await state.keys.get("message-secret", ["chat:sender:id"]))["chat:sender:id"];
            assert.deepEqual(Buffer.from(secret!.secret), Buffer.from(bytes));
            assert.equal(secret!.timestampS, 1700000000);
            const syncKey = (await state.keys.get("app-state-sync-key", ["AAAA"]))["AAAA"];
            assert.deepEqual(Buffer.from(syncKey!.keyData!), Buffer.from(bytes));
            assert.deepEqual((await state.keys.get("device-list", ["user"]))["user"], ["0", "1"]);

            await state.keys.set({ session: { "user.0": null } });
            assert.deepEqual(await state.keys.get("session", ["user.0"]), {});
        });

        it("persists credentials across useAuthState calls", async () => {
            const first = await useAuthState(adapter, { session });
            await first.saveCreds();
            const second = await useAuthState(adapter, { session });
            assert.deepEqual(
                Buffer.from(second.state.creds.noiseKey.public),
                Buffer.from(first.state.creds.noiseKey.public),
            );
            assert.equal(second.state.creds.registrationId, first.state.creds.registrationId);
        });

        it("keeps every record from concurrent writes to different ids", async () => {
            await Promise.all(
                Array.from({ length: 20 }, (_, writer) =>
                    adapter.write(session, {
                        upsert: Array.from({ length: 10 }, (_, index) => record(`w${writer}-${index}`, `"${writer}"`)),
                        delete: [],
                    }),
                ),
            );

            const ids = await collect(adapter.listIds(session, "session"));
            assert.equal(ids.length, 200);
        });

        it("keeps every id complete after concurrent writes to the same ids", async () => {
            const ids = Array.from({ length: 10 }, (_, index) => `shared-${index}`);
            await Promise.all(
                Array.from({ length: 10 }, (_, writer) =>
                    adapter.write(session, { upsert: ids.map((id) => record(id, `"${writer}"`)), delete: [] }),
                ),
            );

            const stored = await adapter.get(session, "session", ids);
            assert.equal(stored.size, ids.length);
            for (const value of stored.values()) {
                assert.match(value, /^"\d"$/);
            }
        });

        it("rejects operations after close, and close can be repeated", async () => {
            await adapter.close();
            await adapter.close();
            await assert.rejects(adapter.get(session, "session", ["a"]), isClosedError);
            await assert.rejects(adapter.write(session, { upsert: [record("a", "1")], delete: [] }), isClosedError);
            await assert.rejects(adapter.clear(session), isClosedError);
            await assert.rejects(collect(adapter.listIds(session, "session")), isClosedError);
        });
    });
};
