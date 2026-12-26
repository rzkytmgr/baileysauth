import { BaileysAuthError } from "../core/errors";
import {
    DEFAULT_STORE_NAME,
    SCHEMA_VERSION,
    VERSION_RECORD,
} from "../core/schema";
import type {
    ClearOptions,
    RecordType,
    StorageAdapter,
    StoredRecord,
    StoredRecordRef,
    WriteBatch,
} from "../core/types";
import { validateIdentifier } from "../core/validate";
import { chunk } from "./chunk";
import type {
    SqlAdapterOptions,
    SqlDialect,
    SqlExecutor,
} from "./types";

const MAX_ROWS_PER_STATEMENT = 1000;
const MAX_BYTES_PER_STATEMENT = 4 * 1024 * 1024;
const LIST_PAGE_SIZE = 100;
const LIST_IDS_PAGE_SIZE = 1000;

export const createSqlAdapter = (
    dialect: SqlDialect,
    executor: SqlExecutor,
    options: SqlAdapterOptions = {},
): StorageAdapter => {
    const tableName = validateIdentifier(options.table ?? DEFAULT_STORE_NAME, "table");
    const table = dialect.quoteIdentifier(tableName);
    let closed = false;

    const assertOpen = () => {
        if (closed) {
            throw new BaileysAuthError("CLOSED", `The ${dialect.name} adapter is closed`);
        }
    };

    const placeholders = (first: number, count: number) =>
        Array.from({ length: count }, (_, offset) => dialect.placeholder(first + offset)).join(", ");

    const idsPerStatement = Math.min(MAX_ROWS_PER_STATEMENT, dialect.maxParameters - 2);
    const rowsPerUpsert = Math.min(MAX_ROWS_PER_STATEMENT, Math.floor(dialect.maxParameters / 4));

    const upsertRows = async (target: SqlExecutor, session: string, records: readonly StoredRecord[]) => {
        const chunks = chunk(records, {
            maxItems: rowsPerUpsert,
            maxBytes: MAX_BYTES_PER_STATEMENT,
            sizeOf: (record) => Buffer.byteLength(record.value) + Buffer.byteLength(record.id),
        });
        for (const rows of chunks) {
            const params = rows.flatMap((row) => [session, row.type, row.id, row.value]);
            await target.execute(dialect.upsert(table, rows.length), params);
        }
    };

    const deleteRows = async (target: SqlExecutor, session: string, refs: readonly StoredRecordRef[]) => {
        const idsByType = new Map<RecordType, string[]>();
        for (const ref of refs) {
            const ids = idsByType.get(ref.type) ?? [];
            ids.push(ref.id);
            idsByType.set(ref.type, ids);
        }
        for (const [type, ids] of idsByType) {
            for (const part of chunk(ids, { maxItems: idsPerStatement })) {
                await target.execute(
                    `DELETE FROM ${table} WHERE session = ${dialect.placeholder(1)} AND type = ${
                        dialect.placeholder(2)
                    } AND id IN (${placeholders(3, part.length)})`,
                    [session, type, ...part],
                );
            }
        }
    };

    const readVersion = async (): Promise<number | undefined> => {
        let rows: { value: unknown; }[];
        try {
            rows = await executor.query<{ value: unknown; }>(
                `SELECT value FROM ${table} WHERE session = ${dialect.placeholder(1)} AND type = ${
                    dialect.placeholder(2)
                } AND id = ${dialect.placeholder(3)}`,
                [VERSION_RECORD.session, VERSION_RECORD.type, VERSION_RECORD.id],
            );
        } catch (error) {
            throw new BaileysAuthError(
                "INCOMPATIBLE_SCHEMA",
                `Table "${tableName}" does not have the baileysauth schema; it may come from baileysauth v2, which needs a migration`,
                { cause: error },
            );
        }
        const [row] = rows;
        return row === undefined ? undefined : Number(row.value);
    };

    async function* paginate<R extends { id: unknown; }>(
        session: string,
        type: RecordType,
        columns: string,
        pageSize: number,
    ): AsyncGenerator<R> {
        let after: string | undefined;
        while (true) {
            assertOpen();
            const params: unknown[] = [session, type];
            let sql = `SELECT ${columns} FROM ${table} WHERE session = ${dialect.placeholder(1)} AND type = ${
                dialect.placeholder(2)
            }`;
            if (after !== undefined) {
                params.push(after);
                sql += ` AND id > ${dialect.placeholder(3)}`;
            }
            sql += ` ORDER BY id LIMIT ${pageSize}`;

            const rows = await executor.query<R>(sql, params);
            yield* rows;
            if (rows.length < pageSize) {
                return;
            }
            after = String(rows[rows.length - 1]!.id);
        }
    }

    return {
        name: dialect.name,

        init: async () => {
            assertOpen();
            await dialect.initialize(executor, table);
            let version = await readVersion();
            if (version === undefined) {
                try {
                    await upsertRows(executor, VERSION_RECORD.session, [
                        {
                            type: VERSION_RECORD.type as RecordType,
                            id: VERSION_RECORD.id,
                            value: String(SCHEMA_VERSION),
                        },
                    ]);
                    return;
                } catch (error) {
                    // Concurrent first inits can collide on this row (InnoDB reports a deadlock);
                    // the init that won has written it by then.
                    version = await readVersion();
                    if (version === undefined) {
                        throw error;
                    }
                }
            }
            if (!Number.isInteger(version) || version > SCHEMA_VERSION) {
                throw new BaileysAuthError(
                    "INCOMPATIBLE_SCHEMA",
                    `Table "${tableName}" uses schema version ${version}, this baileysauth release supports up to ${SCHEMA_VERSION}`,
                );
            }
        },

        get: async (session, type, ids) => {
            assertOpen();
            const result = new Map<string, string>();
            for (const part of chunk(ids, { maxItems: idsPerStatement })) {
                const rows = await executor.query<{ id: unknown; value: unknown; }>(
                    `SELECT id, value FROM ${table} WHERE session = ${dialect.placeholder(1)} AND type = ${
                        dialect.placeholder(2)
                    } AND id IN (${placeholders(3, part.length)})`,
                    [session, type, ...part],
                );
                for (const row of rows) {
                    result.set(String(row.id), String(row.value));
                }
            }
            return result;
        },

        write: async (session, batch: WriteBatch) => {
            assertOpen();
            if (batch.upsert.length === 0 && batch.delete.length === 0) {
                return;
            }
            await executor.transaction(async (tx) => {
                await deleteRows(tx, session, batch.delete);
                await upsertRows(tx, session, batch.upsert);
            });
        },

        listIds: async function*(session, type) {
            for await (const row of paginate<{ id: unknown; }>(session, type, "id", LIST_IDS_PAGE_SIZE)) {
                yield String(row.id);
            }
        },

        list: async function*(session, type) {
            const rows = paginate<{ id: unknown; value: unknown; }>(session, type, "id, value", LIST_PAGE_SIZE);
            for await (const row of rows) {
                yield [String(row.id), String(row.value)] as const;
            }
        },

        clear: async (session, options?: ClearOptions) => {
            assertOpen();
            const preserved = options?.preserveTypes ?? [];
            let sql = `DELETE FROM ${table} WHERE session = ${dialect.placeholder(1)}`;
            if (preserved.length > 0) {
                sql += ` AND type NOT IN (${placeholders(2, preserved.length)})`;
            }
            await executor.execute(sql, [session, ...preserved]);
        },

        close: async () => {
            if (closed) {
                return;
            }
            closed = true;
            await executor.close();
        },
    };
};
