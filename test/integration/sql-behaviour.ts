import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
    describe,
    it,
    type TestContext,
} from "node:test";
import { useAuthState } from "../../src/core/auth-state";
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
    /** Adapter owning its pool, plus a way to end every server connection of that pool. */
    killable: (table: string) => Promise<{ adapter: StorageAdapter; kill: () => Promise<void>; }>;
}

const hasCode = (code: BaileysAuthError["code"]) => (error: unknown) =>
    error instanceof BaileysAuthError && error.code === code;

const uniqueTable = () => `it_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

const describeError = (error: unknown): string => {
    const cause = (error as { cause?: unknown; }).cause;
    return cause === undefined ? String(error) : `${String(error)} <- ${describeError(cause)}`;
};

export const runSqlBehaviour = (target: SqlBehaviourTarget) => {
    describe(`${target.name} specifics`, () => {
        /** Closes the adapters and drops the table after the test, whether it passed or not. */
        const track = (t: TestContext, table: string | undefined, ...adapters: StorageAdapter[]) => {
            t.after(async () => {
                await Promise.allSettled(adapters.map((adapter) => adapter.close()));
                if (table !== undefined) {
                    await target.raw(`DROP TABLE IF EXISTS ${target.quote(table)}`);
                }
            });
            return adapters;
        };

        it("keeps ids that differ only in letter case apart", async (t) => {
            const [adapter] = track(t, undefined, target.createAdapter());
            await adapter!.init();
            const session = randomUUID();
            t.after(() => adapter!.clear(session).catch(() => undefined));
            await adapter!.write(session, {
                upsert: [
                    { type: "app-state-sync-key", id: "AbCd", value: "upper" },
                    { type: "app-state-sync-key", id: "abcd", value: "lower" },
                ],
                delete: [],
            });
            const rows = await adapter!.get(session, "app-state-sync-key", ["AbCd", "abcd"]);
            assert.deepEqual(Object.fromEntries(rows), { AbCd: "upper", abcd: "lower" });
        });

        it("stores a multi-megabyte value", async (t) => {
            const table = uniqueTable();
            const [adapter] = track(t, table, target.createAdapter(table));
            await adapter!.init();
            const session = randomUUID();
            const value = "v".repeat(6 * 1024 * 1024);
            await adapter!.write(session, { upsert: [{ type: "session", id: "big", value }], delete: [] });
            assert.equal((await adapter!.get(session, "session", ["big"])).get("big")?.length, value.length);
        });

        it("initializes one new table from many adapters at once", async (t) => {
            const table = uniqueTable();
            const adapters = track(t, table, ...Array.from({ length: 5 }, () => target.createAdapter(table)));
            const results = await Promise.allSettled(adapters.map((adapter) => adapter.init()));
            const failures = results.flatMap((result) =>
                result.status === "rejected" ? [describeError(result.reason)] : []
            );
            assert.deepEqual(failures, []);
            const rows = await target.raw(`SELECT value FROM ${target.quote(table)} WHERE type = 'meta'`);
            assert.equal(rows.length, 1);
        });

        it("refuses a table with the baileysauth v2 layout", async (t) => {
            const table = uniqueTable();
            await target.raw(
                `CREATE TABLE ${target.quote(table)} (session VARCHAR(40), identifier VARCHAR(100), value TEXT)`,
            );
            const [adapter] = track(t, table, target.createAdapter(table));
            await assert.rejects(adapter!.init(), hasCode("INCOMPATIBLE_SCHEMA"));
        });

        it("does not close a pool it was given", async (t) => {
            const table = uniqueTable();
            const { adapter, probe, release } = target.userPool(table);
            track(t, table, adapter);
            t.after(release);
            await adapter.init();
            await adapter.close();
            await assert.doesNotReject(probe());
        });

        it("recovers after the server ends its connections", async (t) => {
            const table = uniqueTable();
            const { adapter, kill } = await target.killable(table);
            track(t, table, adapter);
            const { state } = await useAuthState(adapter, { session: randomUUID() });
            await state.keys.set({ "lid-mapping": { a: "1@lid" } });

            await kill();

            // A pool may notice the dead connection only on the next query; that query must fail cleanly.
            await state.keys.get("lid-mapping", ["a"]).catch((error: unknown) => {
                assert.ok(hasCode("ADAPTER_FAILURE")(error), describeError(error));
            });
            await state.keys.set({ "lid-mapping": { b: "2@lid" } });
            assert.deepEqual(await state.keys.get("lid-mapping", ["a", "b"]), { a: "1@lid", b: "2@lid" });
        });
    });
};
