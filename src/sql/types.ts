export type SqlRow = Record<string, unknown>;

export interface SqlExecutor {
    query<R extends SqlRow = SqlRow>(sql: string, params: readonly unknown[]): Promise<R[]>;
    execute(sql: string, params: readonly unknown[]): Promise<void>;
    /** Runs `work` on one connection inside BEGIN/COMMIT, rolling back when it throws. */
    transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T>;
    close(): Promise<void>;
}

export interface SqlDialect {
    readonly name: string;
    readonly maxParameters: number;
    quoteIdentifier(name: string): string;
    /** `index` starts at 1. */
    placeholder(index: number): string;
    /**
     * Multi-row upsert into `(session, type, id, value)` with placeholders numbered from 1,
     * four per row in that column order. `table` is already quoted.
     */
    upsert(table: string, rows: number): string;
    /** Creates the table with primary key (session, type, id) when missing. `table` is already quoted. */
    initialize(executor: SqlExecutor, table: string): Promise<void>;
}

export interface SqlAdapterOptions {
    /** Defaults to "baileys_auth". */
    table?: string;
}
