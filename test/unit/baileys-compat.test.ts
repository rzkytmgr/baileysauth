import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addTransactionCapability, type SignalDataSet } from "baileys";
import { memory } from "../../src/adapters/memory";
import { useAuthState } from "../../src/core/auth-state";
import type { StorageAdapter } from "../../src/core/types";
import { createSqlAdapter } from "../../src/sql";
import { openSqlite, sqliteDialect, sqliteExecutor } from "../support/sqlite";

const silent = {
    level: "silent",
    child: () => silent,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
};

const instrumented = (base: StorageAdapter) => {
    const calls = { get: 0, write: 0 };
    let failWrites = 0;
    const adapter: StorageAdapter = {
        ...base,
        get: (...args) => {
            calls.get++;
            return base.get(...args);
        },
        write: async (...args) => {
            calls.write++;
            if (failWrites > 0) {
                failWrites--;
                throw new Error("transient failure");
            }
            return base.write(...args);
        },
    };
    return { adapter, calls, failNextWrites: (count: number) => (failWrites = count) };
};

const preKey = (seed: number) => ({ public: Buffer.from([seed]), private: Buffer.from([seed, seed]) });

const setup = async (base: StorageAdapter) => {
    const { adapter, calls, failNextWrites } = instrumented(base);
    const { state } = await useAuthState(adapter, { session: "compat" });
    const keys = addTransactionCapability(state.keys, silent as never, { maxCommitRetries: 3, delayBetweenTriesMs: 1 });
    return { keys, raw: state.keys, calls, failNextWrites };
};

const adapters: [string, () => StorageAdapter][] = [
    ["memory", () => memory()],
    ["sqlite", () => createSqlAdapter(sqliteDialect, sqliteExecutor(openSqlite()))],
];

for (const [name, create] of adapters) {
    describe(`Baileys addTransactionCapability over ${name}`, () => {
        it("commits writes only when the transaction finishes", async () => {
            const { keys, raw } = await setup(create());
            await keys.transactWith({ records: [{ type: "pre-key", id: "1" }] }, async () => {
                await keys.set({ "pre-key": { 1: preKey(1) } });
                assert.deepEqual(await raw.get("pre-key", ["1"]), {});
                assert.deepEqual(Buffer.from((await keys.get("pre-key", ["1"]))["1"]!.private), Buffer.from([1, 1]));
            });
            assert.deepEqual(Buffer.from((await raw.get("pre-key", ["1"]))["1"]!.private), Buffer.from([1, 1]));
        });

        it("discards every write when the transaction throws", async () => {
            const { keys, raw, calls } = await setup(create());
            await assert.rejects(
                keys.transactWith({ records: [{ type: "pre-key", id: "2" }] }, async () => {
                    await keys.set({ "pre-key": { 2: preKey(2) } });
                    throw new Error("abort");
                }),
                /abort/,
            );
            assert.equal(calls.write, 0);
            assert.deepEqual(await raw.get("pre-key", ["2"]), {});
        });

        it("sends all mutations of a transaction as one adapter write", async () => {
            const { keys, raw, calls } = await setup(create());
            await keys.transactWith(
                {
                    records: [
                        { type: "pre-key", id: "3" },
                        { type: "session", id: "a" },
                    ],
                },
                async () => {
                    await keys.set({ "pre-key": { 3: preKey(3) } });
                    await keys.set({ session: { a: Buffer.from([7]) } } as SignalDataSet);
                },
            );
            assert.equal(calls.write, 1);
            assert.deepEqual([...(await raw.get("session", ["a"]))["a"]!], [7]);
        });

        it("retries a failed commit", async () => {
            const { keys, raw, calls, failNextWrites } = await setup(create());
            failNextWrites(1);
            await keys.transactWith({ records: [{ type: "pre-key", id: "4" }] }, async () => {
                await keys.set({ "pre-key": { 4: preKey(4) } });
            });
            assert.equal(calls.write, 2);
            assert.ok((await raw.get("pre-key", ["4"]))["4"]);
        });

        it("serves repeated reads inside a transaction from its cache", async () => {
            const { keys, raw, calls } = await setup(create());
            await raw.set({ "pre-key": { 5: preKey(5) } });
            const before = calls.get;
            await keys.transactWith({ records: [{ type: "pre-key", id: "5" }] }, async () => {
                await keys.get("pre-key", ["5"]);
                await keys.get("pre-key", ["5"]);
            });
            assert.equal(calls.get - before, 1);
        });

        // Inside a transaction Baileys only deletes pre-keys it has read, as it does when consuming one.
        it("applies deletes made inside a transaction", async () => {
            const { keys, raw } = await setup(create());
            await raw.set({ "pre-key": { 6: preKey(6) }, session: { b: Buffer.from([1]) } } as SignalDataSet);
            await keys.transactWith(
                {
                    records: [
                        { type: "pre-key", id: "6" },
                        { type: "session", id: "b" },
                    ],
                },
                async () => {
                    await keys.get("pre-key", ["6"]);
                    await keys.set({ "pre-key": { 6: null }, session: { b: null } });
                },
            );
            assert.deepEqual(await raw.get("pre-key", ["6"]), {});
            assert.deepEqual(await raw.get("session", ["b"]), {});
        });
    });
}
