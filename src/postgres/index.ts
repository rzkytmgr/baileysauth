import pg from "pg";
import type {
    Pool,
    PoolClient,
    PoolConfig,
} from "pg";
import { DEFAULT_STORE_NAME } from "../core/schema";
import type { StorageAdapter } from "../core/types";
import { validateIdentifier } from "../core/validate";
import { LEGACY_DEFAULT_STORE_NAME } from "../migrate/legacy-format";
import { createSqlLegacySource } from "../migrate/sql-source";
import type { LegacySource } from "../migrate/types";
import { createSqlAdapter } from "../sql/adapter";
import {
    resolveConnection,
    type ConnectionSource,
} from "../sql/connection";
import type {
    SqlAdapterOptions,
    SqlDialect,
    SqlExecutor,
    SqlRow,
} from "../sql/types";

export type PostgresAdapterOptions = SqlAdapterOptions & ConnectionSource<Pool, PoolConfig>;

/** `table` defaults to "baileys_session", the v1/v2 default. */
export type PostgresLegacyOptions = SqlAdapterOptions & ConnectionSource<Pool, PoolConfig>;

const postgresDialect: SqlDialect = {
    name: "postgres",
    maxParameters: 65535,
    quoteIdentifier: (name) => `"${name.replaceAll("\"", "\"\"")}"`,
    placeholder: (index) => `$${index}`,
    upsert: (table, rows) =>
        `INSERT INTO ${table} (session, type, id, value) VALUES ${
            Array.from(
                { length: rows },
                (_, row) => `($${row * 4 + 1}, $${row * 4 + 2}, $${row * 4 + 3}, $${row * 4 + 4})`,
            ).join(", ")
        } ON CONFLICT (session, type, id) DO UPDATE SET value = EXCLUDED.value`,
    // The advisory lock serializes concurrent CREATE TABLE IF NOT EXISTS, which can otherwise fail
    // with a duplicate pg_type entry. COLLATE "C" gives byte order for the keyset pagination.
    initialize: (executor, table) =>
        executor.transaction(async (tx) => {
            await tx.execute("SELECT pg_advisory_xact_lock(hashtext($1))", [`baileysauth:${table}`]);
            await tx.execute(
                `CREATE TABLE IF NOT EXISTS ${table} (
                    session VARCHAR(128) COLLATE "C" NOT NULL,
                    type VARCHAR(32) COLLATE "C" NOT NULL,
                    id VARCHAR(512) COLLATE "C" NOT NULL,
                    value TEXT NOT NULL,
                    PRIMARY KEY (session, type, id)
                )`,
                [],
            );
        }),
};

const clientExecutor = (client: Pool | PoolClient): SqlExecutor => {
    const executor: SqlExecutor = {
        query: async <R extends SqlRow>(sql: string, params: readonly unknown[]) => {
            const result = await client.query(sql, [...params]);
            return result.rows as R[];
        },
        execute: async (sql, params) => {
            await client.query(sql, [...params]);
        },
        transaction: (work) => work(executor),
        close: async () => undefined,
    };
    return executor;
};

const poolExecutor = (pool: Pool, owned: boolean): SqlExecutor => ({
    ...clientExecutor(pool),
    transaction: async (work) => {
        const client = await pool.connect();
        let releaseError: Error | undefined;
        try {
            await client.query("BEGIN");
            try {
                const result = await work(clientExecutor(client));
                await client.query("COMMIT");
                return result;
            } catch (error) {
                await client.query("ROLLBACK").catch((rollbackError: Error) => {
                    releaseError = rollbackError;
                });
                throw error;
            }
        } finally {
            client.release(releaseError);
        }
    },
    close: async () => {
        if (owned) {
            await pool.end();
        }
    },
});

const createExecutor = (options: Partial<{ pool: Pool; connectionString: string; config: PoolConfig; }>) => {
    const source = resolveConnection<Pool, PoolConfig>("postgres", options);
    if (source.kind === "pool") {
        return poolExecutor(source.pool, false);
    }
    const pool = new pg.Pool(source.kind === "connectionString" ? { connectionString: source.value } : source.value);
    // Without a listener, an idle client dropped by the server crashes the process;
    // pg already discards that client from the pool.
    pool.on("error", () => undefined);
    return poolExecutor(pool, true);
};

export const postgres = (options: PostgresAdapterOptions): StorageAdapter => {
    const table = validateIdentifier(options.table ?? DEFAULT_STORE_NAME, "table");
    return createSqlAdapter(postgresDialect, createExecutor(options), { table });
};

export const postgresLegacy = (options: PostgresLegacyOptions): LegacySource => {
    const table = validateIdentifier(options.table ?? LEGACY_DEFAULT_STORE_NAME, "table");
    return createSqlLegacySource(postgresDialect, createExecutor(options), table);
};
