import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import type { AuthenticationCreds } from "baileys";
import useBaileysAuthStateV2 from "baileysauth-v2";
import { MongoClient } from "mongodb";
import mysql2 from "mysql2/promise";
import pg from "pg";
import { useAuthState } from "../../src/core/auth-state";
import type { StorageAdapter } from "../../src/core/types";
import { migrateLegacy } from "../../src/migrate";
import type { LegacySource } from "../../src/migrate/types";
import { mongodb, mongodbLegacy } from "../../src/mongodb";
import { mysql, mysqlLegacy } from "../../src/mysql";
import { postgres, postgresLegacy } from "../../src/postgres";

const env = process.env;
const mysqlUrl = `mysql://${env.TEST_MYSQL_USER ?? "root"}:${env.TEST_MYSQL_PASSWORD ?? "password"}@${
    env.TEST_MYSQL_HOST ?? "localhost"
}:${env.TEST_MYSQL_PORT ?? 3306}/${env.TEST_MYSQL_DATABASE ?? "baileysauth"}`;
const postgresUrl = `postgres://${env.TEST_PG_USER ?? "postgres"}:${env.TEST_PG_PASSWORD ?? "password"}@${
    env.TEST_PG_HOST ?? "localhost"
}:${env.TEST_PG_PORT ?? 5432}/${env.TEST_PG_DATABASE ?? "postgres"}`;
const mongoUrl = `mongodb://${env.TEST_MONGO_USER ?? "mongo"}:${env.TEST_MONGO_PASSWORD ?? "password"}@${
    env.TEST_MONGO_HOST ?? "localhost"
}:${env.TEST_MONGO_PORT ?? 27017}/baileysauth_migrate?authSource=admin`;

const unique = (prefix: string) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
const sessions = ["bot-one", "bot-two"];

const signalKeys = (seed: number) => ({
    "pre-key": { 1: { public: Buffer.from([seed, 1]), private: Buffer.from([seed, 2]) } },
    session: { "628123@s.whatsapp.net.0": Buffer.from([seed, 3, 255]) },
    "app-state-sync-key": { AAAAAA: { keyData: Buffer.from([seed, 4]), timestamp: 1700000000 } },
    "lid-mapping": { "628123": "99887766@lid" },
    "sender-key-memory": { "group@g.us": { "628123@s.whatsapp.net": true } },
});

/** Writes sessions with the published baileysauth 2.0.0 and returns their credentials. */
const seedWithV2 = async (connection: string, store: Record<string, string>) => {
    const creds = new Map<string, AuthenticationCreds>();
    for (const [index, session] of sessions.entries()) {
        const auth = await useBaileysAuthStateV2(connection, { session, ...store });
        auth.state.creds.registered = true;
        await auth.state.keys.set(signalKeys(index + 1) as never);
        await auth.saveCreds();
        await auth.close();
        creds.set(session, auth.state.creds);
    }
    return creds;
};

const assertMigrated = async (target: StorageAdapter, creds: Map<string, AuthenticationCreds>) => {
    for (const [index, session] of sessions.entries()) {
        const { state } = await useAuthState(target, { session });
        const expected = creds.get(session)!;
        const seed = index + 1;

        assert.equal(state.creds.registrationId, expected.registrationId);
        assert.equal(state.creds.registered, true);
        assert.deepEqual(Buffer.from(state.creds.noiseKey.private), Buffer.from(expected.noiseKey.private));
        assert.deepEqual(Buffer.from(state.creds.signedPreKey.signature), Buffer.from(expected.signedPreKey.signature));

        const preKey = (await state.keys.get("pre-key", ["1"]))["1"]!;
        assert.deepEqual(Buffer.from(preKey.private), Buffer.from([seed, 2]));
        const signalSession = (await state.keys.get("session", ["628123@s.whatsapp.net.0"]))[
            "628123@s.whatsapp.net.0"
        ]!;
        assert.deepEqual(Buffer.from(signalSession), Buffer.from([seed, 3, 255]));
        const syncKey = (await state.keys.get("app-state-sync-key", ["AAAAAA"]))["AAAAAA"]!;
        assert.deepEqual(Buffer.from(syncKey.keyData!), Buffer.from([seed, 4]));
        assert.deepEqual(await state.keys.get("lid-mapping", ["628123"]), { "628123": "99887766@lid" });
        assert.deepEqual(await state.keys.get("sender-key-memory", ["group@g.us"]), {
            "group@g.us": { "628123@s.whatsapp.net": true },
        });
    }
};

const runMigration = async (from: LegacySource, to: StorageAdapter) => {
    const report = await migrateLegacy({ from, to });
    assert.deepEqual(
        report.sessions.map(({ session, status, verified, warnings }) => ({ session, status, verified, warnings })),
        sessions.map((session) => ({ session, status: "migrated", verified: true, warnings: [] })),
    );
    const again = await migrateLegacy({ from, to });
    assert.deepEqual(
        again.sessions.map((session) => session.status),
        ["skipped", "skipped"],
    );
};

const mysqlAdmin = mysql2.createPool({ uri: mysqlUrl, connectionLimit: 2 });
const postgresAdmin = new pg.Pool({ connectionString: postgresUrl, max: 2 });
const mongoAdmin = new MongoClient(mongoUrl);
const cleanup: (() => Promise<unknown>)[] = [];
const opened: { close: () => Promise<void> }[] = [];
const own = <T extends { close: () => Promise<void> }>(store: T) => {
    opened.push(store);
    return store;
};

after(async () => {
    await Promise.allSettled(opened.map((store) => store.close()));
    for (const step of cleanup) {
        await step();
    }
    await mongoAdmin.db().dropDatabase();
    await Promise.all([mysqlAdmin.end(), postgresAdmin.end(), mongoAdmin.close()]);
});

describe("migrating stores written by baileysauth 2.0.0", () => {
    it("mysql to mysql, leaving the source unchanged", async () => {
        const legacyTable = unique("legacy");
        const newTable = unique("migrated");
        cleanup.push(() => mysqlAdmin.query(`DROP TABLE IF EXISTS \`${legacyTable}\`, \`${newTable}\``));
        const creds = await seedWithV2(mysqlUrl, { table: legacyTable });
        const [[before]] = (await mysqlAdmin.query(`SELECT COUNT(*) AS n FROM \`${legacyTable}\``)) as never as [
            [{ n: number }],
        ];

        const from = own(mysqlLegacy({ connectionString: mysqlUrl, table: legacyTable }));
        const to = own(mysql({ connectionString: mysqlUrl, table: newTable }));
        await runMigration(from, to);
        await assertMigrated(to, creds);

        const [[afterCount]] = (await mysqlAdmin.query(`SELECT COUNT(*) AS n FROM \`${legacyTable}\``)) as never as [
            [
                {
                    n: number;
                },
            ],
        ];
        assert.equal(afterCount.n, before.n);
    });

    it("postgres to postgres", async () => {
        const legacyTable = unique("legacy");
        const newTable = unique("migrated");
        cleanup.push(() => postgresAdmin.query(`DROP TABLE IF EXISTS "${legacyTable}", "${newTable}"`));
        const creds = await seedWithV2(postgresUrl, { table: legacyTable });

        const from = own(postgresLegacy({ connectionString: postgresUrl, table: legacyTable }));
        const to = own(postgres({ connectionString: postgresUrl, table: newTable }));
        await runMigration(from, to);
        await assertMigrated(to, creds);
    });

    it("mongodb to mongodb", async () => {
        const legacyCollection = unique("legacy");
        const creds = await seedWithV2(mongoUrl, { collection: legacyCollection });

        const from = own(mongodbLegacy({ uri: mongoUrl, collection: legacyCollection }));
        const to = own(mongodb({ uri: mongoUrl, collection: unique("migrated") }));
        await runMigration(from, to);
        await assertMigrated(to, creds);
    });

    it("mysql to postgres", async () => {
        const legacyTable = unique("legacy");
        const newTable = unique("migrated");
        cleanup.push(() => mysqlAdmin.query(`DROP TABLE IF EXISTS \`${legacyTable}\``));
        cleanup.push(() => postgresAdmin.query(`DROP TABLE IF EXISTS "${newTable}"`));
        const creds = await seedWithV2(mysqlUrl, { table: legacyTable });

        const from = own(mysqlLegacy({ connectionString: mysqlUrl, table: legacyTable }));
        const to = own(postgres({ connectionString: postgresUrl, table: newTable }));
        await runMigration(from, to);
        await assertMigrated(to, creds);
    });
});
