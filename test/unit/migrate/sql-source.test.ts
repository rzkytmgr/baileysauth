import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memory } from "../../../src/adapters/memory";
import { migrateLegacy } from "../../../src/migrate";
import { createSqlLegacySource } from "../../../src/migrate/sql-source";
import { openSqlite, sqliteDialect, sqliteExecutor } from "../../support/sqlite";

const seed = async (rows: [string, string, string | null][]) => {
    const executor = sqliteExecutor(openSqlite());
    await executor.execute("CREATE TABLE baileys_session (session TEXT, identifier TEXT, value TEXT)", []);
    for (const row of rows) {
        await executor.execute("INSERT INTO baileys_session VALUES (?, ?, ?)", row);
    }
    return createSqlLegacySource(sqliteDialect, executor, "baileys_session");
};

const collect = async <T>(iterable: AsyncIterable<T>) => {
    const items: T[] = [];
    for await (const item of iterable) {
        items.push(item);
    }
    return items;
};

describe("createSqlLegacySource", () => {
    it("pages through every session and record in order", async () => {
        const rows: [string, string, string | null][] = [];
        for (let index = 0; index < 501; index++) {
            rows.push([`s${String(index).padStart(3, "0")}`, "creds", "{}"]);
        }
        for (let index = 0; index < 1001; index++) {
            rows.push(["s000", `session_${String(index).padStart(4, "0")}`, `"${index}"`]);
        }
        const source = await seed(rows);

        const sessions = await collect(source.sessions());
        assert.equal(sessions.length, 501);
        assert.equal(new Set(sessions).size, 501);

        const records = await collect(source.records("s000"));
        assert.equal(records.length, 1002);
        assert.deepEqual(
            records.map((record) => record.identifier),
            [...records.map((record) => record.identifier)].sort(),
        );
        await source.close();
    });

    it("returns credentials, null values and missing sessions as stored", async () => {
        const source = await seed([
            ["a", "creds", '{"x":1}'],
            ["b", "creds", null],
            ["a", "session_1", null],
        ]);

        assert.equal(await source.credentials("a"), '{"x":1}');
        assert.equal(await source.credentials("b"), null);
        assert.equal(await source.credentials("missing"), undefined);
        assert.deepEqual(await collect(source.records("a")), [
            { identifier: "creds", value: '{"x":1}' },
            { identifier: "session_1", value: null },
        ]);
        await source.close();
    });

    it("feeds migrateLegacy end to end", async () => {
        const source = await seed([
            ["bot", "creds", '{"registrationId":7}'],
            ["bot", "pre-key_1", '{"k":1}'],
        ]);
        const report = await migrateLegacy({ from: source, to: memory() });
        assert.deepEqual(
            report.sessions.map(({ status, counts }) => ({ status, counts })),
            [{ status: "migrated", counts: { "pre-key": 1, creds: 1 } }],
        );
        await source.close();
    });
});
