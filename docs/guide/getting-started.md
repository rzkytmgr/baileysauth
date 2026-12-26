# Getting started

## Requirements

- Node.js 22.13 or newer
- Baileys `>=7.2.0 <8`
- ESM (`import`) or CommonJS (`require`)

## Installation

Install baileysauth with the driver of your database:

::: code-group

```bash [MySQL / MariaDB]
npm install baileysauth mysql2
```

```bash [PostgreSQL]
npm install baileysauth pg
```

```bash [MongoDB]
npm install baileysauth mongodb
```

:::

## Quick start

Create an adapter for your database, then pass it to `useAuthState` with a session name:

```typescript
import makeWASocket from "baileys";
import { useAuthState } from "baileysauth";
import { postgres } from "baileysauth/postgres";

const adapter = postgres({ connectionString: process.env.DATABASE_URL! });
const { state, saveCreds } = await useAuthState(adapter, { session: "my-bot" });

const sock = makeWASocket({ auth: state });
sock.ev.on("creds.update", saveCreds);
```

The table is created on first use. On the first start Baileys emits a QR code in the `connection.update` event; once it is scanned, the login is stored and later starts reuse it.

## A complete bot

This bot reconnects when the connection drops and deletes its session when it is logged out:

<<< @/../examples/postgres.ts

## Next steps

- [Sessions and lifecycle](./sessions): many sessions, logging out and shutting down.
- Adapter options for [MySQL](../adapters/mysql), [PostgreSQL](../adapters/postgres) and [MongoDB](../adapters/mongodb).
- [Errors](../reference/errors) and what to do about them.
