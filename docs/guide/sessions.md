# Sessions and lifecycle

## Sessions

A session is one WhatsApp login. Its name is the `session` option of `useAuthState`: 1 to 128 characters, without control characters.

One adapter serves any number of sessions, all in the same table or collection:

<<< @/../examples/mysql.ts

## Reconnecting

Call `useAuthState` again with the same adapter and session when you create a new socket. The adapter initializes its table only once.

## Logging out

When Baileys reports `DisconnectReason.loggedOut`, the stored login is no longer valid. Call `clear()` to delete the session, credentials included; the next start shows a new QR code.

`state.keys.clear()` is different: it deletes the signal keys but keeps the credentials.

## Shutting down

`adapter.close()` releases the pool or client the adapter created. Call it once, when your process stops. After that, every call on the adapter fails with a [`CLOSED`](../reference/errors) error.

A pool or client you passed in yourself is never closed by baileysauth; close it after the adapter.
