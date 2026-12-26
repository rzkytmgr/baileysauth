import { DatabaseSync } from "node:sqlite";
import type {
    SqlDialect,
    SqlExecutor,
    SqlRow,
} from "../../src/sql";

export const sqliteDialect: SqlDialect = {
    name: "sqlite",
    maxParameters: 32766,
    quoteIdentifier: (name) => `"${name.replaceAll("\"", "\"\"")}"`,
    placeholder: () => "?",
    upsert: (table, rows) =>
        `INSERT INTO ${table} (session, type, id, value) VALUES ${
            Array.from({ length: rows }, () => "(?, ?, ?, ?)").join(", ")
        } ON CONFLICT (session, type, id) DO UPDATE SET value = excluded.value`,
    initialize: (executor, table) =>
        executor.execute(
            `CREATE TABLE IF NOT EXISTS ${table} (
                session TEXT NOT NULL,
                type TEXT NOT NULL,
                id TEXT NOT NULL,
                value TEXT NOT NULL,
                PRIMARY KEY (session, type, id)
            )`,
            [],
        ),
};

type Param = string | number | bigint | null | Uint8Array;

export const sqliteExecutor = (db: DatabaseSync): SqlExecutor => {
    let queue: Promise<unknown> = Promise.resolve();
    let closed = false;

    // One synchronous connection: transactions must not interleave across awaits.
    const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
        const next = queue.then(work, work);
        queue = next.catch(() => undefined);
        return next;
    };

    const direct: SqlExecutor = {
        query: async <R extends SqlRow>(sql: string, params: readonly unknown[]) =>
            db.prepare(sql).all(...(params as Param[])) as R[],
        execute: async (sql, params) => {
            db.prepare(sql).run(...(params as Param[]));
        },
        transaction: (work) => work(direct),
        close: async () => undefined,
    };

    return {
        query: (sql, params) => exclusive(() => direct.query(sql, params)),
        execute: (sql, params) => exclusive(() => direct.execute(sql, params)),
        transaction: (work) =>
            exclusive(async () => {
                db.exec("BEGIN IMMEDIATE");
                try {
                    const result = await work(direct);
                    db.exec("COMMIT");
                    return result;
                } catch (error) {
                    db.exec("ROLLBACK");
                    throw error;
                }
            }),
        close: async () => {
            if (!closed) {
                closed = true;
                db.close();
            }
        },
    };
};

export const openSqlite = () => new DatabaseSync(":memory:");
