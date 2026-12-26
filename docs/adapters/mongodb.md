# MongoDB

```bash
npm install baileysauth mongodb
```

<<< @/../examples/mongodb.ts

## Options

Pass either `uri` or `client`.

| Option       | Default                 | Notes                                                                   |
| ------------ | ----------------------- | ----------------------------------------------------------------------- |
| `uri`        |                         | The adapter creates the client, connects it and closes it in `close()`. |
| `client`     |                         | Your own `MongoClient`. The adapter never closes it.                    |
| `database`   | the database in the URI |                                                                         |
| `collection` | `"baileys_auth"`        | Letters, digits and `_`, at most 63 characters.                         |

## Collection

Documents have the fields `session`, `type`, `id` and `value`, with a unique index on `(session, type, id)`.

Batches are written in a transaction on replica sets and sharded clusters. A standalone server has no transactions, so each batch is written in order but not atomically.

The driver can be `mongodb` 6.18 or newer, 7 or 8. Versions 6.18 and 8 are tested.
