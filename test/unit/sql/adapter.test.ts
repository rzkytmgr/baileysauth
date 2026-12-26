import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BaileysAuthError } from "../../../src/core/errors";
import { createSqlAdapter, type SqlDialect, type SqlExecutor, type SqlRow } from "../../../src/sql";

interface Statement {
    sql: string;
    params: readonly unknown[];
    inTransaction: boolean;
}

const fakeDialect = (maxParameters = 1000): SqlDialect => ({
    name: "fake",
    maxParameters,
    quoteIdentifier: (name) => `[${name}]`,
    placeholder: (index) => `$${index}`,
    upsert: (table, rows) =>
        `UPSERT ${table} ${Array.from(
            { length: rows },
            (_, row) => `($${row * 4 + 1}, $${row * 4 + 2}, $${row * 4 + 3}, $${row * 4 + 4})`,
        ).join(", ")}`,
    initialize: (executor, table) => executor.execute(`CREATE ${table}`, []),
});

const fakeExecutor = (respond: (sql: string, params: readonly unknown[]) => SqlRow[] = () => []) => {
    const statements: Statement[] = [];
    let transactions = 0;
    const make = (inTransaction: boolean): SqlExecutor => ({
        query: async <R extends SqlRow>(sql: string, params: readonly unknown[]) => {
            statements.push({ sql, params, inTransaction });
            return respond(sql, params) as R[];
        },
        execute: async (sql, params) => {
            statements.push({ sql, params, inTransaction });
        },
        transaction: async (work) => {
            transactions++;
            return work(make(true));
        },
        close: async () => undefined,
    });
    return { executor: make(false), statements, transactions: () => transactions };
};

const hasCode = (code: BaileysAuthError["code"]) => (error: unknown) =>
    error instanceof BaileysAuthError && error.code === code;

describe("createSqlAdapter", () => {
    it("rejects unsafe table names", () => {
        const { executor } = fakeExecutor();
        assert.throws(
            () => createSqlAdapter(fakeDialect(), executor, { table: "auth; DROP" }),
            hasCode("INVALID_OPTION"),
        );
    });

    it("uses baileys_auth as the default table and quotes it with the dialect", async () => {
        const { executor, statements } = fakeExecutor();
        await createSqlAdapter(fakeDialect(), executor).get("s", "session", ["a"]);
        assert.match(statements[0]!.sql, /FROM \[baileys_auth\] WHERE/);
    });

    it("splits reads so a statement never exceeds the parameter limit", async () => {
        const { executor, statements } = fakeExecutor();
        const ids = Array.from({ length: 10 }, (_, index) => `id-${index}`);
        await createSqlAdapter(fakeDialect(6), executor).get("s", "session", ids);

        assert.equal(statements.length, 3);
        for (const statement of statements) {
            assert.ok(statement.params.length <= 6);
            assert.deepEqual(statement.params.slice(0, 2), ["s", "session"]);
        }
        assert.deepEqual(
            statements.flatMap((statement) => statement.params.slice(2)),
            ids,
        );
        assert.equal(
            statements[0]!.sql,
            "SELECT id, value FROM [baileys_auth] WHERE session = $1 AND type = $2 AND id IN ($3, $4, $5, $6)",
        );
    });

    it("maps returned rows to strings", async () => {
        const { executor } = fakeExecutor(() => [
            { id: "a", value: "1" },
            { id: 7, value: Buffer.from("2") },
        ]);
        const rows = await createSqlAdapter(fakeDialect(), executor).get("s", "session", ["a", "7"]);
        assert.deepEqual(Object.fromEntries(rows), { a: "1", "7": "2" });
    });

    it("writes deletes then upserts in one transaction, grouping deletes by type", async () => {
        const { executor, statements, transactions } = fakeExecutor();
        await createSqlAdapter(fakeDialect(), executor).write("s", {
            upsert: [{ type: "session", id: "a", value: "1" }],
            delete: [
                { type: "session", id: "b" },
                { type: "pre-key", id: "1" },
                { type: "session", id: "c" },
            ],
        });

        assert.equal(transactions(), 1);
        assert.ok(statements.every((statement) => statement.inTransaction));
        assert.deepEqual(
            statements.map((statement) => statement.sql),
            [
                "DELETE FROM [baileys_auth] WHERE session = $1 AND type = $2 AND id IN ($3, $4)",
                "DELETE FROM [baileys_auth] WHERE session = $1 AND type = $2 AND id IN ($3)",
                "UPSERT [baileys_auth] ($1, $2, $3, $4)",
            ],
        );
        assert.deepEqual(statements[0]!.params, ["s", "session", "b", "c"]);
        assert.deepEqual(statements[2]!.params, ["s", "session", "a", "1"]);
    });

    it("skips the transaction for an empty batch", async () => {
        const { executor, transactions } = fakeExecutor();
        await createSqlAdapter(fakeDialect(), executor).write("s", { upsert: [], delete: [] });
        assert.equal(transactions(), 0);
    });

    it("splits upserts by the parameter limit", async () => {
        const { executor, statements } = fakeExecutor();
        const upsert = Array.from({ length: 5 }, (_, index) => ({
            type: "session" as const,
            id: `${index}`,
            value: "v",
        }));
        await createSqlAdapter(fakeDialect(8), executor).write("s", { upsert, delete: [] });

        assert.deepEqual(
            statements.map((statement) => statement.params.length),
            [8, 8, 4],
        );
    });

    it("splits upserts so one statement stays around 4 MB", async () => {
        const { executor, statements } = fakeExecutor();
        const value = "x".repeat(1024 * 1024);
        const upsert = Array.from({ length: 9 }, (_, index) => ({ type: "session" as const, id: `${index}`, value }));
        await createSqlAdapter(fakeDialect(), executor).write("s", { upsert, delete: [] });

        assert.deepEqual(
            statements.map((statement) => statement.params.length / 4),
            [3, 3, 3],
        );
    });

    it("pages through listings with a keyset on id", async () => {
        const ids = Array.from({ length: 2500 }, (_, index) => `id-${String(index).padStart(4, "0")}`);
        const { executor, statements } = fakeExecutor((sql, params) => {
            const after = sql.includes("id >") ? String(params[2]) : "";
            const limit = Number(/LIMIT (\d+)/.exec(sql)![1]);
            return ids
                .filter((id) => id > after)
                .slice(0, limit)
                .map((id) => ({ id }));
        });

        const listed: string[] = [];
        for await (const id of createSqlAdapter(fakeDialect(), executor).listIds("s", "session")) {
            listed.push(id);
        }

        assert.deepEqual(listed, ids);
        assert.equal(statements.length, 3);
        assert.equal(
            statements[0]!.sql,
            "SELECT id FROM [baileys_auth] WHERE session = $1 AND type = $2 ORDER BY id LIMIT 1000",
        );
        assert.equal(
            statements[1]!.sql,
            "SELECT id FROM [baileys_auth] WHERE session = $1 AND type = $2 AND id > $3 ORDER BY id LIMIT 1000",
        );
        assert.deepEqual(statements[1]!.params, ["s", "session", "id-0999"]);
    });

    it("clears a session and keeps preserved types", async () => {
        const { executor, statements } = fakeExecutor();
        const adapter = createSqlAdapter(fakeDialect(), executor);
        await adapter.clear("s");
        await adapter.clear("s", { preserveTypes: ["creds", "pre-key"] });

        assert.deepEqual(
            statements.map((statement) => [statement.sql, statement.params]),
            [
                ["DELETE FROM [baileys_auth] WHERE session = $1", ["s"]],
                ["DELETE FROM [baileys_auth] WHERE session = $1 AND type NOT IN ($2, $3)", ["s", "creds", "pre-key"]],
            ],
        );
    });

    it("closes the executor once", async () => {
        let closes = 0;
        const { executor } = fakeExecutor();
        executor.close = async () => {
            closes++;
        };
        const adapter = createSqlAdapter(fakeDialect(), executor);
        await adapter.close();
        await adapter.close();
        assert.equal(closes, 1);
    });
});
