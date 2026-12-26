# MySQL and MariaDB

```bash
npm install baileysauth mysql2
```

```typescript
import { mysql } from "baileysauth/mysql";

const adapter = mysql({ connectionString: "mysql://user:password@localhost:3306/bot" });
```

## Options

Pass exactly one connection source.

| Option             | Default          | Notes                                                                    |
| ------------------ | ---------------- | ------------------------------------------------------------------------ |
| `connectionString` |                  | The adapter creates a pool and closes it in `close()`.                   |
| `config`           |                  | `mysql2` `PoolOptions`. The adapter creates and closes the pool.         |
| `pool`             |                  | Your own `mysql2/promise` pool. The adapter uses it and never closes it. |
| `table`            | `"baileys_auth"` | Letters, digits and `_`, at most 63 characters.                          |

```typescript
mysql({ config: { host: "localhost", user: "root", password, database: "bot", connectionLimit: 10 } });
mysql({ pool, table: "whatsapp_auth" });
```

## Table

The table is created on first use, as InnoDB with `utf8mb4_bin` so that ids differing only in letter case stay apart:

| Column    | Type           |
| --------- | -------------- |
| `session` | `VARCHAR(128)` |
| `type`    | `VARCHAR(32)`  |
| `id`      | `VARCHAR(512)` |
| `value`   | `LONGTEXT`     |

The primary key is `(session, type, id)`. Each batch of key writes is one transaction.

Tested with MySQL 8 and 9 and MariaDB 11.
