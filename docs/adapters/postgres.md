# PostgreSQL

```bash
npm install baileysauth pg
```

```typescript
import { postgres } from "baileysauth/postgres";

const adapter = postgres({ connectionString: "postgres://user:password@localhost:5432/bot" });
```

## Options

Pass exactly one connection source.

| Option             | Default          | Notes                                                        |
| ------------------ | ---------------- | ------------------------------------------------------------ |
| `connectionString` |                  | The adapter creates a pool and closes it in `close()`.       |
| `config`           |                  | `pg` `PoolConfig`. The adapter creates and closes the pool.  |
| `pool`             |                  | Your own `pg` pool. The adapter uses it and never closes it. |
| `table`            | `"baileys_auth"` | Letters, digits and `_`, at most 63 characters.              |

```typescript
postgres({ config: { host: "localhost", user: "postgres", password, database: "bot" } });
postgres({ pool, table: "whatsapp_auth" });
```

## Table

The table is created on first use:

| Column    | Type                       |
| --------- | -------------------------- |
| `session` | `VARCHAR(128) COLLATE "C"` |
| `type`    | `VARCHAR(32) COLLATE "C"`  |
| `id`      | `VARCHAR(512) COLLATE "C"` |
| `value`   | `TEXT`                     |

The primary key is `(session, type, id)`. Each batch of key writes is one transaction.

An idle connection that the server drops is discarded from a pool the adapter created, without crashing the process.
