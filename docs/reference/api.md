# API

## `useAuthState(adapter, options)`

```typescript
import { useAuthState } from "baileysauth";

const { state, saveCreds, clear } = await useAuthState(adapter, { session: "my-bot" });
```

| Option    | Required | Notes                                                                       |
| --------- | -------- | --------------------------------------------------------------------------- |
| `session` | yes      | Name of the WhatsApp login, 1 to 128 characters without control characters. |
| `logger`  | no       | An object with `trace`, `debug` and `warn`, such as a pino logger.          |

The first call on an adapter creates its table or collection. Credentials are loaded, or created when the session is new.

### Returned value

| Property      | Description                                                   |
| ------------- | ------------------------------------------------------------- |
| `state.creds` | The credentials.                                              |
| `state.keys`  | The signal key store.                                         |
| `saveCreds()` | Saves the credentials. Call it on every `creds.update` event. |
| `clear()`     | Deletes the whole session, credentials included.              |

Pass `state` to `makeWASocket({ auth: state })`.

### `state.keys`

| Method           | Description                                                            |
| ---------------- | ---------------------------------------------------------------------- |
| `get(type, ids)` | Reads keys of one type. Missing ids are left out of the result.        |
| `set(data)`      | Writes and deletes (`null`) keys of several types as one atomic batch. |
| `clear()`        | Deletes every signal key of the session and keeps the credentials.     |
| `list(type)`     | Async iterable of `[id, value]` pairs of one type.                     |
| `listIds(type)`  | Async iterable of the ids of one type.                                 |

Baileys calls these itself; `list` and `listIds` are also useful for inspecting a session.

## Adapters

| Factory                                     | Import                 |
| ------------------------------------------- | ---------------------- |
| [`mysql(options)`](../adapters/mysql)       | `baileysauth/mysql`    |
| [`postgres(options)`](../adapters/postgres) | `baileysauth/postgres` |
| [`mongodb(options)`](../adapters/mongodb)   | `baileysauth/mongodb`  |
| [`memory()`](../adapters/memory)            | `baileysauth`          |

Every adapter has `close()`, which releases what the adapter created. See [Sessions and lifecycle](../guide/sessions#shutting-down).

## Other exports

| Export                                                            | From                                               | Description                                                                                    |
| ----------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `BaileysAuthError`, `isBaileysAuthError`                          | `baileysauth`                                      | See [Errors](./errors).                                                                        |
| `CREDS_TYPE`, `CREDS_ID`                                          | `baileysauth`                                      | Type and id under which credentials are stored.                                                |
| `MAX_SESSION_LENGTH`                                              | `baileysauth`                                      | `128`.                                                                                         |
| `validateIdentifier(name)`                                        | `baileysauth`                                      | Checks a table or collection name the way the adapters do.                                     |
| `runAdapterConformance`                                           | `baileysauth/testing`                              | See [Writing your own adapter](../advanced/custom-adapter).                                    |
| `createSqlAdapter`                                                | `baileysauth/sql`                                  | Experimental, see [Writing your own adapter](../advanced/custom-adapter#another-sql-database). |
| `migrateLegacy`, `mysqlLegacy`, `postgresLegacy`, `mongodbLegacy` | `baileysauth/migrate` and the adapter entry points | See [Migrating from 1.x or 2.x](../migration).                                                 |

All types, such as `StorageAdapter`, `AuthStateOptions` and `BaileysAuthState`, are exported with them.
