import { createHash } from "node:crypto";
import mysql2 from "mysql2/promise";
import type {
    Pool,
    PoolConnection,
    PoolOptions,
} from "mysql2/promise";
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

export type MySQLAdapterOptions = SqlAdapterOptions & ConnectionSource<Pool, PoolOptions>;

/** `table` defaults to "baileys_session", the v1/v2 default. */
export type MySQLLegacyOptions = SqlAdapterOptions & ConnectionSource<Pool, PoolOptions>;

const mysqlDialect: SqlDialect = {
    name: "mysql",
    maxParameters: 65535,
    quoteIdentifier: (name) => `\`${name.replaceAll("`", "``")}\``,
    placeholder: () => "?",
    // VALUES() is deprecated since MySQL 8.0.20 but, unlike the row alias syntax, MariaDB supports it too.
    upsert: (table, rows) =>
        `INSERT INTO ${table} (session, type, id, value) VALUES ${
            Array.from({ length: rows }, () => "(?, ?, ?, ?)").join(", ")
        } ON DUPLICATE KEY UPDATE value = VALUES(value)`,
    // utf8mb4_bin keeps ids that differ only in case (base64 app-state-sync-key ids) apart.
    // Concurrent CREATE TABLE IF NOT EXISTS on a new table can fail with a metadata-lock deadlock,
    // so creation is serialized with a named lock (names are capped at 64 characters, hence the hash).
    initialize: (executor, table) =>
        executor.transaction(async (tx) => {
            const lock = `baileysauth:${createHash("sha1").update(table).digest("hex")}`;
            const [acquired] = await tx.query<{ acquired: unknown; }>("SELECT GET_LOCK(?, 30) AS acquired", [lock]);
            if (Number(acquired?.acquired) !== 1) {
                throw new Error(`Timed out waiting for the lock that creates ${table}`);
            }
            try {
                await tx.execute(
                    `CREATE TABLE IF NOT EXISTS ${table} (
                        session VARCHAR(128) NOT NULL,
                        type VARCHAR(32) NOT NULL,
                        id VARCHAR(512) NOT NULL,
                        value LONGTEXT NOT NULL,
                        PRIMARY KEY (session, type, id)
                    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`,
                    [],
                );
            } finally {
                await tx.query("SELECT RELEASE_LOCK(?)", [lock]);
            }
        }),
};

// query() rather than execute(): every distinct placeholder count would otherwise become a
// server-side prepared statement and could exhaust max_prepared_stmt_count.
const connectionExecutor = (connection: Pool | PoolConnection): SqlExecutor => {
    const executor: SqlExecutor = {
        query: async <R extends SqlRow>(sql: string, params: readonly unknown[]) => {
            const [rows] = await connection.query(sql, [...params]);
            return rows as R[];
        },
        execute: async (sql, params) => {
            await connection.query(sql, [...params]);
        },
        transaction: (work) => work(executor),
        close: async () => undefined,
    };
    return executor;
};

const poolExecutor = (pool: Pool, owned: boolean): SqlExecutor => ({
    ...connectionExecutor(pool),
    transaction: async (work) => {
        const connection = await pool.getConnection();
        let broken = false;
        try {
            await connection.beginTransaction();
            try {
                const result = await work(connectionExecutor(connection));
                await connection.commit();
                return result;
            } catch (error) {
                await connection.rollback().catch(() => {
                    broken = true;
                });
                throw error;
            }
        } finally {
            if (broken) {
                connection.destroy();
            } else {
                connection.release();
            }
        }
    },
    close: async () => {
        if (owned) {
            await pool.end();
        }
    },
});

const createExecutor = (options: Partial<{ pool: Pool; connectionString: string; config: PoolOptions; }>) => {
    const source = resolveConnection<Pool, PoolOptions>("mysql", options);
    if (source.kind === "pool") {
        return poolExecutor(source.pool, false);
    }
    if (source.kind === "connectionString") {
        return poolExecutor(mysql2.createPool(source.value), true);
    }
    return poolExecutor(mysql2.createPool(source.value), true);
};

export const mysql = (options: MySQLAdapterOptions): StorageAdapter => {
    const table = validateIdentifier(options.table ?? DEFAULT_STORE_NAME, "table");
    return createSqlAdapter(mysqlDialect, createExecutor(options), { table });
};

export const mysqlLegacy = (options: MySQLLegacyOptions): LegacySource => {
    const table = validateIdentifier(options.table ?? LEGACY_DEFAULT_STORE_NAME, "table");
    return createSqlLegacySource(mysqlDialect, createExecutor(options), table);
};
