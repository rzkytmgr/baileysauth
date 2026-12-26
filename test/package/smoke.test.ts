import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
    dirname,
    join,
} from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const runNode = (args: string[]) => execFileSync(process.execPath, args, { cwd: root, encoding: "utf8" });

const PUBLIC_API = [
    "BaileysAuthError",
    "CREDS_ID",
    "CREDS_TYPE",
    "MAX_SESSION_LENGTH",
    "isBaileysAuthError",
    "memory",
    "useAuthState",
    "validateIdentifier",
];

const endToEnd = `
    const { state, saveCreds } = await useAuthState(memory(), { session: "smoke" });
    await state.keys.set({ "lid-mapping": { "1": "x@lid" } });
    await saveCreds();
    const found = await state.keys.get("lid-mapping", ["1"]);
    process.stdout.write(found["1"]);
`;

test("package: build output", async (t) => {
    await t.test("dist contains esm, cjs and both declaration flavours for every entry", () => {
        for (
            const entry of [
                "index",
                "testing/index",
                "sql/index",
                "mysql/index",
                "postgres/index",
                "mongodb/index",
                "migrate/index",
            ]
        ) {
            for (const extension of ["mjs", "cjs", "d.mts", "d.cts"]) {
                const file = `${entry}.${extension}`;
                assert.ok(existsSync(join(root, "dist", file)), `dist/${file} is missing, run "pnpm build" first`);
            }
        }
    });

    await t.test("import exposes the public api", () => {
        const output = runNode([
            "--input-type=module",
            "-e",
            "const api = await import('baileysauth'); process.stdout.write(Object.keys(api).sort().join(','));",
        ]);
        assert.equal(output, PUBLIC_API.join(","));
    });

    await t.test("require exposes the public api", () => {
        const output = runNode([
            "--input-type=commonjs",
            "-e",
            "process.stdout.write(Object.keys(require('baileysauth')).sort().join(','));",
        ]);
        assert.equal(output, PUBLIC_API.join(","));
    });

    await t.test("esm consumer can run a session end to end", () => {
        const script = `import { useAuthState, memory } from "baileysauth";${endToEnd}`;
        assert.equal(runNode(["--input-type=module", "-e", script]), "x@lid");
    });

    await t.test("commonjs consumer can run a session end to end", () => {
        const script = `const { useAuthState, memory } = require("baileysauth"); (async () => {${endToEnd}})();`;
        assert.equal(runNode(["--input-type=commonjs", "-e", script]), "x@lid");
    });

    await t.test("sql subpath resolves in both formats", () => {
        const esm = runNode([
            "--input-type=module",
            "-e",
            "const m = await import('baileysauth/sql'); process.stdout.write(Object.keys(m).join(','));",
        ]);
        const cjs = runNode([
            "--input-type=commonjs",
            "-e",
            "process.stdout.write(Object.keys(require('baileysauth/sql')).join(','));",
        ]);
        assert.equal(esm, "createSqlAdapter");
        assert.equal(cjs, "createSqlAdapter");
    });

    for (
        const [subpath, expected] of [["mysql", "mysql,mysqlLegacy"], ["postgres", "postgres,postgresLegacy"], [
            "mongodb",
            "mongodb,mongodbLegacy",
        ], ["migrate", "migrateLegacy"]]
    ) {
        await t.test(`${subpath} subpath exposes its factories in both formats`, () => {
            const esm = runNode([
                "--input-type=module",
                "-e",
                `const m = await import('baileysauth/${subpath}'); process.stdout.write(Object.keys(m).sort().join(','));`,
            ]);
            const cjs = runNode([
                "--input-type=commonjs",
                "-e",
                `process.stdout.write(Object.keys(require('baileysauth/${subpath}')).sort().join(','));`,
            ]);
            assert.equal(esm, expected);
            assert.equal(cjs, expected);
        });
    }

    await t.test("testing subpath resolves in both formats", () => {
        const esm = runNode([
            "--input-type=module",
            "-e",
            "const m = await import('baileysauth/testing'); process.stdout.write(typeof m.runAdapterConformance);",
        ]);
        const cjs = runNode([
            "--input-type=commonjs",
            "-e",
            "process.stdout.write(typeof require('baileysauth/testing').runAdapterConformance);",
        ]);
        assert.equal(esm, "function");
        assert.equal(cjs, "function");
    });
});
