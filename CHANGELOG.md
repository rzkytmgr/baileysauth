# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-12-27

A rewrite of baileysauth for Baileys 7. Versioning restarts at 0.1.0; see the [migration guide](https://rzkytmgr.github.io/baileysauth/migration) to upgrade from 1.x or 2.x.

### Breaking changes

- `useBaileysAuthState` is replaced by `useAuthState(adapter, { session })`, with one adapter per database: `mysql`, `postgres` and `mongodb` from `baileysauth/mysql`, `baileysauth/postgres` and `baileysauth/mongodb`.
- New storage layout in one table or collection, `baileys_auth` by default. Data from 1.x and 2.x is copied with `migrateLegacy`.
- `session` is required. `wipeCreds()` is now `clear()`, and `close()` moved to the adapter.
- Requires Node.js 22.13 or newer and Baileys `>=7.2.0 <8`.

### Added

- Support for every Baileys 7 key type, including `message-secret`, `lid-mapping`, `device-list`, `tctoken` and `identity-key`, plus the optional `list`, `listIds` and `clear` key store methods.
- Atomic batched writes, and reads with one query per key type.
- Connections from a connection string, driver options, or your own pool or client, which baileysauth never closes.
- MongoDB transactions on replica sets and sharded clusters.
- A schema version record that refuses tables written by a newer release.
- Typed errors with codes (`BaileysAuthError`).
- `memory()` adapter, `runAdapterConformance` for custom adapters (`baileysauth/testing`), and an experimental generic SQL layer (`baileysauth/sql`).
- `migrateLegacy` with `mysqlLegacy`, `postgresLegacy` and `mongodbLegacy` (`baileysauth/migrate`).
- ESM and CommonJS builds with type declarations for both.

### Fixed

- Keys are no longer read and written one record per query.
- The published package loads in plain Node.js ESM.
- Many adapters can initialize a new MySQL table at the same time without deadlocking.

### Removed

- Runtime dependencies `libsignal`, `protobufjs` and `long`; database drivers are optional peer dependencies.
