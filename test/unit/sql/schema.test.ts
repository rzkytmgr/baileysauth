import assert from "node:assert/strict";
import {
    describe,
    it,
} from "node:test";
import { useAuthState } from "../../../src/core/auth-state";
import { BaileysAuthError } from "../../../src/core/errors";
import { createSqlAdapter } from "../../../src/sql";
import {
    openSqlite,
    sqliteDialect,
    sqliteExecutor,
} from "../../support/sqlite";

const hasCode = (code: BaileysAuthError["code"]) => (error: unknown) =>
    error instanceof BaileysAuthError && error.code === code;

const versionRow = (db: ReturnType<typeof openSqlite>, table = "baileys_auth") =>
    db.prepare(`SELECT session, type, id, value FROM "${table}" WHERE type = 'meta'`).all();

describe("sql schema", () => {
    it("creates the table and records schema version 1 on init", async () => {
        const db = openSqlite();
        const adapter = createSqlAdapter(sqliteDialect, sqliteExecutor(db));
        await adapter.init();

        assert.deepEqual(versionRow(db).map((row) => ({ ...row })), [
            { session: "", type: "meta", id: "schema_version", value: "1" },
        ]);
        await adapter.close();
    });

    it("can be initialized repeatedly and by several adapters on one database", async () => {
        const db = openSqlite();
        const first = createSqlAdapter(sqliteDialect, sqliteExecutor(db));
        const second = createSqlAdapter(sqliteDialect, sqliteExecutor(db));
        await first.init();
        await first.init();
        await second.init();
        assert.equal(versionRow(db).length, 1);
    });

    it("uses the configured table name", async () => {
        const db = openSqlite();
        await createSqlAdapter(sqliteDialect, sqliteExecutor(db), { table: "custom_auth" }).init();
        assert.equal(versionRow(db, "custom_auth").length, 1);
    });

    it("keeps the version row out of session data", async () => {
        const db = openSqlite();
        const adapter = createSqlAdapter(sqliteDialect, sqliteExecutor(db));
        const auth = await useAuthState(adapter, { session: "bot" });
        await auth.saveCreds();
        await auth.clear();
        assert.equal(versionRow(db).length, 1);
    });

    it("refuses a table written by a newer schema version", async () => {
        const db = openSqlite();
        await createSqlAdapter(sqliteDialect, sqliteExecutor(db)).init();
        db.exec(`UPDATE "baileys_auth" SET value = '2' WHERE type = 'meta'`);

        await assert.rejects(
            createSqlAdapter(sqliteDialect, sqliteExecutor(db)).init(),
            (error) => hasCode("INCOMPATIBLE_SCHEMA")(error) && /schema version 2/.test((error as Error).message),
        );
    });

    it("refuses a table with the baileysauth v2 layout", async () => {
        const db = openSqlite();
        db.exec(`CREATE TABLE "baileys_auth" (session TEXT, identifier TEXT, value TEXT)`);

        await assert.rejects(
            createSqlAdapter(sqliteDialect, sqliteExecutor(db)).init(),
            (error) => hasCode("INCOMPATIBLE_SCHEMA")(error) && /v2/.test((error as Error).message),
        );
    });

    it("accepts the version row another adapter wrote while its own insert failed", async () => {
        const db = openSqlite();
        const executor = sqliteExecutor(db);
        const execute = executor.execute;
        executor.execute = async (sql, params) => {
            if (sql.startsWith("INSERT")) {
                db.exec(`INSERT INTO "baileys_auth" VALUES ('', 'meta', 'schema_version', '1')`);
                throw new Error("deadlock found when trying to get lock");
            }
            await execute(sql, params);
        };

        await createSqlAdapter(sqliteDialect, executor).init();
        assert.equal(versionRow(db).length, 1);
    });

    it("rethrows a failed version insert when no adapter wrote the row", async () => {
        const executor = sqliteExecutor(openSqlite());
        const execute = executor.execute;
        executor.execute = async (sql, params) => {
            if (sql.startsWith("INSERT")) {
                throw new Error("disk full");
            }
            await execute(sql, params);
        };

        await assert.rejects(createSqlAdapter(sqliteDialect, executor).init(), /disk full/);
    });

    it("rolls a write back entirely when one statement fails", async () => {
        const db = openSqlite();
        const executor = sqliteExecutor(db);
        const adapter = createSqlAdapter(sqliteDialect, executor);
        await adapter.init();
        await adapter.write("s", { upsert: [{ type: "session", id: "keep", value: "1" }], delete: [] });

        const transaction = executor.transaction;
        executor.transaction = (work) =>
            transaction((tx) =>
                work({
                    ...tx,
                    execute: async (sql, params) => {
                        if (sql.startsWith("INSERT")) {
                            throw new Error("disk full");
                        }
                        await tx.execute(sql, params);
                    },
                })
            );

        await assert.rejects(
            adapter.write("s", {
                upsert: [{ type: "session", id: "new", value: "2" }],
                delete: [{ type: "session", id: "keep" }],
            }),
            /disk full/,
        );
        assert.deepEqual(Object.fromEntries(await adapter.get("s", "session", ["keep", "new"])), { keep: "1" });
    });
});
