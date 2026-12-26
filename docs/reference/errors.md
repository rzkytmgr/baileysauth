# Errors

Every error thrown by baileysauth is a `BaileysAuthError` with a `code`. When it wraps another error, such as a driver error, that error is in `error.cause`.

| Code                  | Meaning                                                                                  | What to do                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `INVALID_OPTION`      | An option is missing or invalid, such as two connection sources or an unsafe table name. | Fix the options.                                                                          |
| `ADAPTER_FAILURE`     | The database call failed.                                                                | Check the database and `error.cause`. Baileys retries failed key transactions on its own. |
| `SERIALIZATION`       | A stored value could not be read or a value could not be stored.                         | Usually corrupted data; inspect the record.                                               |
| `INCOMPATIBLE_SCHEMA` | The table was written by a newer baileysauth, or still has the 1.x/2.x layout.           | Upgrade baileysauth, or [migrate](../migration) the old table.                            |
| `CLOSED`              | The adapter was used after `close()`.                                                    | Create a new adapter.                                                                     |

```typescript
import { isBaileysAuthError } from "baileysauth";

try {
  await saveCreds();
} catch (error) {
  if (isBaileysAuthError(error) && error.code === "ADAPTER_FAILURE") {
    console.error("database unavailable", error.cause);
  }
}
```

::: warning import and require in one process
baileysauth ships separate ESM and CommonJS builds. If one process loads it through both `import` and `require`, there are two copies of `BaileysAuthError`, and both `instanceof` and `isBaileysAuthError` match only one of them. In that setup, check `error.code` instead.
:::
