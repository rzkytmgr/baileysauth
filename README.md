<p align="center">
	<p align="center">Baileys Auth</p>
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/whiskeysockets/Baileys?label=baileys&labelColor=0bd09f&color=f2f5f4">
  <img src="https://img.shields.io/github/v/release/rzkytmgr/baileysauth?label=baileysauth&labelColor=cdb34c&color=f2f5f4">
  <br>
  <img src="https://img.shields.io/npm/unpacked-size/baileysauth?label=size">
  <img src="https://img.shields.io/github/actions/workflow/status/rzkytmgr/baileysauth/ci.yaml">
  <img src="https://img.shields.io/npm/v/baileysauth?label=npm%20release">
  <img src="https://img.shields.io/npm/dw/baileysauth">
</p>

<hr>

Store the auth state of [Baileys](https://github.com/WhiskeySockets/Baileys) WhatsApp sockets in MySQL, PostgreSQL or MongoDB, or in any storage you write an adapter for. Many sessions share one table, and every key write is a single atomic batch.

> [!IMPORTANT]
> 0.1.0 is a rewrite with a new API and a new table layout. Coming from baileysauth 1.x or 2.x? Read the [migration guide](https://rzkytmgr.github.io/baileysauth/migration).

**Documentation: [rzkytmgr.github.io/baileysauth](https://rzkytmgr.github.io/baileysauth/)**

## Requirements

- Node.js 22.13 or newer
- Baileys `>=7.2.0 <8`
- ESM (`import`) or CommonJS (`require`)

## Installation

Install baileysauth with the driver of your database:

```bash
# MySQL or MariaDB
npm install baileysauth mysql2

# PostgreSQL
npm install baileysauth pg

# MongoDB
npm install baileysauth mongodb
```

## Quick start

```typescript
import makeWASocket from "baileys";
import { useAuthState } from "baileysauth";
import { postgres } from "baileysauth/postgres";

const adapter = postgres({ connectionString: process.env.DATABASE_URL! });
const { state, saveCreds } = await useAuthState(adapter, { session: "my-bot" });

const sock = makeWASocket({ auth: state });
sock.ev.on("creds.update", saveCreds);
```

The table is created on first use. The [documentation](https://rzkytmgr.github.io/baileysauth/) covers every adapter, the API and errors, and the [examples](https://github.com/rzkytmgr/baileysauth/tree/master/examples) directory has complete bots.

## Documentation

- [Getting started](https://rzkytmgr.github.io/baileysauth/guide/getting-started)
- Adapters: [MySQL and MariaDB](https://rzkytmgr.github.io/baileysauth/adapters/mysql), [PostgreSQL](https://rzkytmgr.github.io/baileysauth/adapters/postgres), [MongoDB](https://rzkytmgr.github.io/baileysauth/adapters/mongodb), [Memory](https://rzkytmgr.github.io/baileysauth/adapters/memory)
- [API reference](https://rzkytmgr.github.io/baileysauth/reference/api) and [errors](https://rzkytmgr.github.io/baileysauth/reference/errors)
- [Writing your own adapter](https://rzkytmgr.github.io/baileysauth/advanced/custom-adapter)
- [Migrating from 1.x or 2.x](https://rzkytmgr.github.io/baileysauth/migration)

## Contributing

Questions and issues are welcome in the [issue tracker](https://github.com/rzkytmgr/baileysauth/issues), and contributions as [pull requests](https://github.com/rzkytmgr/baileysauth/pulls).

```bash
pnpm install
pnpm format:check && pnpm lint && pnpm typecheck
pnpm build
pnpm test           # unit tests
pnpm test:package   # tests against the built and packed package
pnpm docs:dev       # documentation site on localhost
docker compose up --abort-on-container-exit --exit-code-from app --build app   # integration tests on real databases
```

Commit subjects follow `action(domain): message`, for example `feat(postgres): add schema option`.

---
