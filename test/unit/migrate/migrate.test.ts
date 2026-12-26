import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { initAuthCreds } from "baileys";
import { memory } from "../../../src/adapters/memory";
import { useAuthState } from "../../../src/core/auth-state";
import { BaileysAuthError } from "../../../src/core/errors";
import type { StorageAdapter, WriteBatch } from "../../../src/core/types";
import { migrateLegacy } from "../../../src/migrate";
import type { LegacySource } from "../../../src/migrate/types";

const v2Json = (value: unknown) =>
    JSON.stringify(value, (_key, item) => {
        if (Buffer.isBuffer(item) || item instanceof Uint8Array || item?.type === "Buffer") {
            return { type: "Buffer", data: Buffer.from(item?.data || item).toString("base64") };
        }
        return item;
    });

const fakeSource = (data: Record<string, Record<string, string | null>>): LegacySource => ({
    name: "fake (legacy)",
    sessions: async function* () {
        yield* Object.keys(data);
    },
    credentials: async (session) => data[session]?.creds,
    records: async function* (session) {
        for (const [identifier, value] of Object.entries(data[session] ?? {})) {
            yield { identifier, value };
        }
    },
    close: async () => undefined,
});

const recording = (base: StorageAdapter = memory()) => {
    const writes: WriteBatch[] = [];
    const adapter: StorageAdapter = {
        ...base,
        write: async (session, batch) => {
            writes.push(batch);
            await base.write(session, batch);
        },
    };
    return { adapter, writes };
};

const untouchable = (): StorageAdapter =>
    new Proxy({} as StorageAdapter, {
        get: (_target, property) => {
            if (property === "name") {
                return "untouchable";
            }
            return () => {
                throw new Error(`target.${String(property)} must not be called`);
            };
        },
    });

describe("migrateLegacy", () => {
    it("copies every session so useAuthState reads the same credentials and keys", async () => {
        const credsA = initAuthCreds();
        const credsB = initAuthCreds();
        const source = fakeSource({
            a: {
                creds: v2Json(credsA),
                "pre-key_1": v2Json({ public: Buffer.from([1, 2]), private: Buffer.from([3, 4]) }),
                "app-state-sync-key_AAAA": v2Json({ keyData: Buffer.from([9]), timestamp: 1 }),
                "lid-mapping_123": v2Json("456@lid"),
            },
            b: { creds: v2Json(credsB), "device-list_user": v2Json(["0", "1"]) },
        });
        const target = memory();

        const report = await migrateLegacy({ from: source, to: target });

        assert.deepEqual(
            report.sessions.map(({ session, status, verified }) => [session, status, verified]),
            [
                ["a", "migrated", true],
                ["b", "migrated", true],
            ],
        );
        assert.deepEqual(report.sessions[0]!.counts, {
            "pre-key": 1,
            "app-state-sync-key": 1,
            "lid-mapping": 1,
            creds: 1,
        });

        const a = await useAuthState(target, { session: "a" });
        assert.equal(a.state.creds.registrationId, credsA.registrationId);
        assert.deepEqual(Buffer.from(a.state.creds.noiseKey.public), Buffer.from(credsA.noiseKey.public));
        assert.deepEqual(Buffer.from((await a.state.keys.get("pre-key", ["1"]))["1"]!.private), Buffer.from([3, 4]));
        assert.deepEqual([...(await a.state.keys.get("app-state-sync-key", ["AAAA"]))["AAAA"]!.keyData!], [9]);
        assert.deepEqual(await a.state.keys.get("lid-mapping", ["123"]), { "123": "456@lid" });

        const b = await useAuthState(target, { session: "b" });
        assert.equal(b.state.creds.registrationId, credsB.registrationId);
        assert.deepEqual(await b.state.keys.get("device-list", ["user"]), { user: ["0", "1"] });
    });

    it("writes the credentials after every key, in batches of 500", async () => {
        const records: Record<string, string> = { creds: v2Json(initAuthCreds()) };
        for (let index = 0; index < 1200; index++) {
            records[`session_${index}`] = v2Json(Buffer.from([index % 256]));
        }
        const { adapter, writes } = recording();

        await migrateLegacy({ from: fakeSource({ s: records }), to: adapter });

        assert.deepEqual(
            writes.map((batch) => batch.upsert.length),
            [500, 500, 200, 1],
        );
        assert.equal(writes.at(-1)!.upsert[0]!.type, "creds");
    });

    it("skips sessions that already have credentials in the target", async () => {
        const target = memory();
        await (await useAuthState(target, { session: "s" })).saveCreds();
        const { adapter, writes } = recording(target);

        const report = await migrateLegacy({
            from: fakeSource({ s: { creds: v2Json(initAuthCreds()), session_x: v2Json("x") } }),
            to: adapter,
        });

        assert.equal(report.sessions[0]!.status, "skipped");
        assert.equal(writes.length, 0);
    });

    it("leaves the target untouched in a dry run", async () => {
        const report = await migrateLegacy({
            from: fakeSource({ s: { creds: v2Json(initAuthCreds()), session_x: v2Json("x") } }),
            to: untouchable(),
            dryRun: true,
        });

        assert.equal(report.sessions[0]!.status, "dry-run");
        assert.deepEqual(report.sessions[0]!.counts, { session: 1 });
    });

    it("reports rows it cannot migrate instead of dropping them silently", async () => {
        const report = await migrateLegacy({
            from: fakeSource({
                s: {
                    creds: v2Json(initAuthCreds()),
                    "unknown-type_1": v2Json("x"),
                    session_empty: null,
                    session_broken: "{not json",
                    session_ok: v2Json("fine"),
                },
            }),
            to: memory(),
        });

        const [session] = report.sessions;
        assert.equal(session!.status, "migrated");
        assert.deepEqual(session!.counts, { session: 1, creds: 1 });
        assert.deepEqual(session!.warnings.sort(), [
            `skipped "session_broken": value is not valid JSON`,
            `skipped "session_empty": empty value`,
            `skipped "unknown-type_1": unknown key type`,
        ]);
    });

    it("fails a session without credentials before writing anything", async () => {
        const { adapter, writes } = recording();
        const report = await migrateLegacy({ from: fakeSource({ s: { session_x: v2Json("x") } }), to: adapter });

        assert.equal(report.sessions[0]!.status, "failed");
        assert.equal(writes.length, 0);
    });

    it("fails invalid session names and keeps going", async () => {
        const report = await migrateLegacy({
            from: fakeSource({
                "bad\nname": { creds: v2Json(initAuthCreds()) },
                ok: { creds: v2Json(initAuthCreds()) },
            }),
            to: memory(),
        });

        assert.equal(report.sessions[0]!.status, "failed");
        assert.ok(report.sessions[0]!.error instanceof BaileysAuthError);
        assert.equal(report.sessions[1]!.status, "migrated");
    });

    it("records a target failure on that session and continues with the next", async () => {
        const base = memory();
        const adapter: StorageAdapter = {
            ...base,
            write: async (session, batch) => {
                if (session === "first") {
                    throw new Error("disk full");
                }
                await base.write(session, batch);
            },
        };

        const report = await migrateLegacy({
            from: fakeSource({ first: { creds: v2Json(initAuthCreds()) }, second: { creds: v2Json(initAuthCreds()) } }),
            to: adapter,
        });

        assert.equal(report.sessions[0]!.status, "failed");
        assert.match(String((report.sessions[0]!.error as Error).message), /disk full/);
        assert.equal(report.sessions[1]!.status, "migrated");
    });

    it("migrates only the requested sessions", async () => {
        const report = await migrateLegacy({
            from: fakeSource({ a: { creds: v2Json(initAuthCreds()) }, b: { creds: v2Json(initAuthCreds()) } }),
            to: memory(),
            sessions: ["b"],
        });
        assert.deepEqual(
            report.sessions.map((session) => session.session),
            ["b"],
        );
    });

    it("flags a target that ends up with more records than were migrated", async () => {
        const target = memory();
        await target.write("s", { upsert: [{ type: "session", id: "leftover", value: '"x"' }], delete: [] });

        const report = await migrateLegacy({
            from: fakeSource({ s: { creds: v2Json(initAuthCreds()), session_new: v2Json("y") } }),
            to: target,
        });

        assert.equal(report.sessions[0]!.status, "migrated");
        assert.equal(report.sessions[0]!.verified, false);
        assert.match(report.sessions[0]!.warnings.join(), /target holds 2 "session" records, 1 were migrated/);
    });
});
