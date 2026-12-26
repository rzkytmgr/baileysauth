# Migrating from baileysauth 1.x or 2.x to 0.1.0

baileysauth 0.1.0 is a rewrite. The API is new and data is stored in a new table layout, so an upgrade has two parts:

1. Copy your sessions into the new layout once, with `migrateLegacy`.
2. Change your bot to the new API.

The old table is only read, never changed. Until you delete it, rolling back means reinstalling your previous baileysauth version. Devices stay paired: nobody has to scan a QR code again.

## 1. API changes

| 1.x / 2.x                                                        | 0.1.0                                                                                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `import useBaileysAuthState from "baileysauth"`                  | `import { useAuthState } from "baileysauth"` plus the adapter, e.g. `import { mysql } from "baileysauth/mysql"` |
| `useBaileysAuthState("mysql://…", { session, table })`           | `useAuthState(mysql({ connectionString: "mysql://…", table }), { session })`                                    |
| `useBaileysAuthState({ dialect: "mysql", host, user, …, args })` | `mysql({ config: { host, user, … } })`, or `mysql({ pool })` with your own pool                                 |
| `dialect: "pg"`                                                  | `postgres(…)` from `baileysauth/postgres`                                                                       |
| `dialect: "mongodb"`                                             | `mongodb({ uri })` or `mongodb({ client })` from `baileysauth/mongodb`                                          |
| `wipeCreds()`                                                    | `clear()`                                                                                                       |
| `close()`                                                        | `adapter.close()`                                                                                               |
| `session` optional, default `"baileys_session"`                  | `session` required                                                                                              |
| table or collection default `"baileys_session"`                  | default `"baileys_auth"`                                                                                        |

Before:

```typescript
import useBaileysAuthState from "baileysauth";

const { state, saveCreds } = await useBaileysAuthState("postgres://localhost/bot", { session: "my-bot" });
```

After:

```typescript
import { useAuthState } from "baileysauth";
import { postgres } from "baileysauth/postgres";

const adapter = postgres({ connectionString: "postgres://localhost/bot" });
const { state, saveCreds } = await useAuthState(adapter, { session: "my-bot" });
```

::: warning Session names
Session names are copied as they are. If you never set `session` before, your session is called `baileys_session`, so pass `{ session: "baileys_session" }` to `useAuthState`.
:::

## 2. Migrating the data

Every 1.x and 2.x release used the same layout, so this works for all of them.

1. **Stop the bots** that use the old table, so it does not change while you copy it.
2. **Do a dry run.** It reads and checks every session without writing anything.
3. **Migrate.**
4. **Deploy your bot** with the new API, pointing at the new table.

<<< @/../examples/migrate.ts

The source and the target can be different databases, as above, or the same one. The old sources are `mysqlLegacy`, `postgresLegacy` and `mongodbLegacy`. They take the same connection options as the new adapters, and `table` (or `collection`) defaults to the old `"baileys_session"`.

| Option     | Notes                                                               |
| ---------- | ------------------------------------------------------------------- |
| `from`     | Old store, from `mysqlLegacy`, `postgresLegacy` or `mongodbLegacy`. |
| `to`       | Any new adapter.                                                    |
| `sessions` | Only these sessions. Default: every session in the old store.       |
| `dryRun`   | Read and check without writing.                                     |
| `logger`   | Same shape as the `useAuthState` logger.                            |

`migrateLegacy` does not close `from` or `to`.

## 3. Reading the report

`report.sessions` has one entry per session:

| Field                | Meaning                                                                                                                                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status: "migrated"` | Copied.                                                                                                                                                                          |
| `status: "skipped"`  | The session already has credentials in the target and was left alone, so a running bot is never overwritten.                                                                     |
| `status: "failed"`   | The session stopped; `error` or `warnings` say why. Other sessions continue. Credentials are written last, so a session that failed before them is copied again on the next run. |
| `status: "dry-run"`  | Checked only.                                                                                                                                                                    |
| `counts`             | Records copied per key type.                                                                                                                                                     |
| `verified`           | `false` when the target holds a different number of keys than were copied, e.g. leftovers from an earlier test in the same table.                                                |
| `warnings`           | Records that could not be copied (unknown key type, empty value, invalid JSON), and why.                                                                                         |

## 4. Good to know

- **Safe to run again.** Credentials are written last. If a run stops halfway, that session has no credentials in the target yet and is copied again on the next run, and finished sessions are skipped.
- **Session names must be valid** in 0.1.0: 1 to 128 characters, no control characters. Others are reported as `failed`.
- **baileysauth 2.0.0 does not load in plain Node.js ESM**, because its imports lack file extensions. If that is why you are upgrading, 0.1.0 works with both `import` and `require`.
- **Delete the old table** only once the bots run well on the new one.
