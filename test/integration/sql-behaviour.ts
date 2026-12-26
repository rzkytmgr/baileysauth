import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
    describe,
    it,
} from "node:test";
import { BaileysAuthError } from "../../src/core/errors";
import type { StorageAdapter } from "../../src/core/types";

export interface SqlBehaviourTarget {
    name: string;
    createAdapter: (table?: string) => StorageAdapter;
    /** Runs raw SQL on a separate connection. */
    raw: (sql: string) => Promise<unknown[]>;
    quote: (name: string) => string;
    /** Adapter over a pool the test owns, plus a probe that fails once that pool is closed. */
    userPool: (
        table: string,
    ) => { adapter: StorageAdapter; probe: () => Promise<unknown>; release: () => Promise<void>; };
}

const hasCode = (code: BaileysAuthError["code"]) => (error: unknown) =>
    error instanceof BaileysAuthError && error.code === code;

const uniqueTable = () => `it_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

export const runSqlBehaviour = (target: SqlBehaviourTarget) => {
    describe(`${target.name} specifics`, () => {
        it("keeps ids that differ only in letter case apart", async () => {
            const adapter = target.createAdapter();
            await adapter.init();
            const session = randomUUID();
            await adapter.write(session, {
                upsert: [
                    { type: "app-state-sync-key", id: "AbCd", value: "upper" },
                    { type: "app-state-sync-key", id: "abcd", value: "lower" },
                ],
                delete: [],
            });
            const rows = await adapter.get(session, "app-state-sync-key", ["AbCd", "abcd"]);
            assert.deepEqual(Object.fromEntries(rows), { AbCd: "upper", abcd: "lower" });
            await adapter.clear(session);
            await adapter.close();
        });

        it("stores a multi-megabyte value", async () => {
            const adapter = target.createAdapter();
            await adapter.init();
            const session = randomUUID();
            const value = "v".repeat(6 * 1024 * 1024);
            await adapter.write(session, { upsert: [{ type: "session", id: "big", value }], delete: [] });
            assert.equal((await adapter.get(session, "session", ["big"])).get("big")?.length, value.length);
            await adapter.clear(session);
            await adapter.close();
        });

        it("initializes one new table from many adapters at once", async () => {
            const table = uniqueTable();
            const adapters = Array.from({ length: 5 }, () => target.createAdapter(table));
            await Promise.all(adapters.map((adapter) => adapter.init()));
            const rows = await target.raw(`SELECT value FROM ${target.quote(table)} WHERE type = 'meta'`);
            assert.equal(rows.length, 1);
            await Promise.all(adapters.map((adapter) => adapter.close()));
            await target.raw(`DROP TABLE ${target.quote(table)}`);
        });

        it("refuses a table with the baileysauth v2 layout", async () => {
            const table = uniqueTable();
            await target.raw(
                `CREATE TABLE ${target.quote(table)} (session VARCHAR(40), identifier VARCHAR(100), value TEXT)`,
            );
            const adapter = target.createAdapter(table);
            await assert.rejects(adapter.init(), hasCode("INCOMPATIBLE_SCHEMA"));
            await adapter.close();
            await target.raw(`DROP TABLE ${target.quote(table)}`);
        });

        it("does not close a pool it was given", async () => {
            const table = uniqueTable();
            const { adapter, probe, release } = target.userPool(table);
            await adapter.init();
            await adapter.close();
            await assert.doesNotReject(probe());
            await release();
            await target.raw(`DROP TABLE ${target.quote(table)}`);
        });
    });
};
