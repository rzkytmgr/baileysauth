# Writing your own adapter

`useAuthState` handles everything Baileys-specific: serialization, credentials and the key store. An adapter only stores strings, so supporting another database means implementing one small interface.

## The `StorageAdapter` contract

```typescript
import type { StorageAdapter } from "baileysauth";

interface StorageAdapter {
    readonly name: string;
    init(): Promise<void>;
    get(session: string, type: RecordType, ids: readonly string[]): Promise<Map<string, string>>;
    write(session: string, batch: WriteBatch): Promise<void>;
    listIds(session: string, type: RecordType): AsyncIterable<string>;
    list(session: string, type: RecordType): AsyncIterable<readonly [id: string, value: string]>;
    clear(session: string, options?: ClearOptions): Promise<void>;
    close(): Promise<void>;
}
```

Every method takes the session, so one adapter and its connections serve many sessions. The rules:

- `init()` can be called many times, also by several processes at once, and prepares the storage.
- `get()` leaves ids that do not exist out of the map.
- `write()` applies the whole batch, `{ upsert, delete }`, atomically.
- `clear()` deletes every record of the session except the types in `options.preserveTypes`.
- `close()` can be called many times. Every later call on the adapter fails with a `BaileysAuthError` whose code is `CLOSED`.

Errors your adapter throws reach the caller as `ADAPTER_FAILURE`, with your error as the cause.

## Testing it

`baileysauth/testing` runs the same conformance suite as the built-in adapters on `node:test`. The factory is called once per test and must return a new adapter that is not initialized yet:

```typescript
import { runAdapterConformance } from "baileysauth/testing";
import { myAdapter } from "./my-adapter";

runAdapterConformance("my adapter", () => myAdapter({ url: process.env.TEST_URL }));
```

Each test uses its own random session, so a shared test database is fine.

## Another SQL database

::: warning Experimental
`baileysauth/sql` may change in minor releases while baileysauth is below 1.0.
:::

For a SQL database, `createSqlAdapter(dialect, executor, { table })` implements the whole contract: batching within the parameter limit, keyset pagination, transactions and the schema version. You provide two objects:

```typescript
import { createSqlAdapter, type SqlDialect, type SqlExecutor } from "baileysauth/sql";

const dialect: SqlDialect = {
    name: "my-sql",
    maxParameters: 32766,
    quoteIdentifier: (name) => `"${name}"`,
    placeholder: (index) => `$${index}`, // index starts at 1
    upsert: (table, rows) => "...", // multi-row upsert of (session, type, id, value), 4 placeholders per row
    initialize: (executor, table) => executor.execute(`CREATE TABLE IF NOT EXISTS ${table} (...)`, []),
};

const executor: SqlExecutor = {
    query: async (sql, params) => [], // rows as plain objects
    execute: async (sql, params) => {},
    transaction: async (work) => work(executor), // run work on one connection inside BEGIN/COMMIT
    close: async () => {},
};

const adapter = createSqlAdapter(dialect, executor, { table: "baileys_auth" });
```

The [MySQL](https://github.com/rzkytmgr/baileysauth/blob/master/src/mysql/index.ts) and [PostgreSQL](https://github.com/rzkytmgr/baileysauth/blob/master/src/postgres/index.ts) adapters are complete examples of a dialect and an executor.
