import type {
    SqlDialect,
    SqlExecutor,
} from "../sql/types";
import { LEGACY_CREDS_IDENTIFIER } from "./legacy-format";
import type {
    LegacyRecord,
    LegacySource,
} from "./types";

const PAGE_SIZE = 500;

export const createSqlLegacySource = (
    dialect: Pick<SqlDialect, "name" | "quoteIdentifier" | "placeholder">,
    executor: SqlExecutor,
    tableName: string,
): LegacySource => {
    const table = dialect.quoteIdentifier(tableName);
    const p = dialect.placeholder;

    return {
        name: `${dialect.name} (legacy)`,

        sessions: async function*() {
            let after: string | undefined;
            while (true) {
                const rows = await executor.query<{ session: unknown; }>(
                    after === undefined
                        ? `SELECT DISTINCT session FROM ${table} ORDER BY session LIMIT ${PAGE_SIZE}`
                        : `SELECT DISTINCT session FROM ${table} WHERE session > ${
                            p(1)
                        } ORDER BY session LIMIT ${PAGE_SIZE}`,
                    after === undefined ? [] : [after],
                );
                for (const row of rows) {
                    yield String(row.session);
                }
                if (rows.length < PAGE_SIZE) {
                    return;
                }
                after = String(rows[rows.length - 1]!.session);
            }
        },

        credentials: async (session) => {
            const rows = await executor.query<{ value: unknown; }>(
                `SELECT value FROM ${table} WHERE session = ${p(1)} AND identifier = ${p(2)}`,
                [session, LEGACY_CREDS_IDENTIFIER],
            );
            const value = rows[0]?.value;
            return value === undefined || value === null ? value as null | undefined : String(value);
        },

        records: async function*(session) {
            let after: string | undefined;
            while (true) {
                const params: unknown[] = [session];
                let sql = `SELECT identifier, value FROM ${table} WHERE session = ${p(1)}`;
                if (after !== undefined) {
                    params.push(after);
                    sql += ` AND identifier > ${p(2)}`;
                }
                const rows = await executor.query<{ identifier: unknown; value: unknown; }>(
                    `${sql} ORDER BY identifier LIMIT ${PAGE_SIZE}`,
                    params,
                );
                for (const row of rows) {
                    yield {
                        identifier: String(row.identifier),
                        value: row.value === null ? null : String(row.value),
                    } satisfies LegacyRecord;
                }
                if (rows.length < PAGE_SIZE) {
                    return;
                }
                after = String(rows[rows.length - 1]!.identifier);
            }
        },

        close: () => executor.close(),
    };
};
