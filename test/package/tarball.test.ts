import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
    cpSync,
    mkdirSync,
    mkdtempSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
    dirname,
    join,
} from "node:path";
import {
    after,
    before,
    describe,
    it,
} from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SUBPATHS = ["", "/testing", "/sql", "/mysql", "/postgres", "/mongodb", "/migrate"];
const PEERS = ["baileys", "mysql2", "pg", "mongodb", "@types/node"];

let consumer: string;
let files: string[];

const run = (command: string, args: string[], cwd = consumer) =>
    execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Unpacks the npm tarball into a consumer project outside the repository, with the peers linked in. */
before(() => {
    consumer = mkdtempSync(join(tmpdir(), "baileysauth-consumer-"));
    const [packed] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", consumer], root)) as {
        filename: string;
        files: { path: string; }[];
    }[];
    files = packed!.files.map((file) => file.path).sort();

    const installed = join(consumer, "node_modules", "baileysauth");
    mkdirSync(installed, { recursive: true });
    run("tar", ["-xzf", join(consumer, packed!.filename), "-C", installed, "--strip-components=1"]);
    for (const peer of PEERS) {
        const link = join(consumer, "node_modules", peer);
        mkdirSync(dirname(link), { recursive: true });
        symlinkSync(join(root, "node_modules", peer), link, "dir");
    }
    writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true }));
});

after(() => rmSync(consumer, { recursive: true, force: true }));

describe("package: published tarball", () => {
    it("ships only the build output and package metadata", () => {
        const unexpected = files.filter((file) =>
            !file.startsWith("dist/") && !/^(package\.json|README\.md|LICENSE)$/.test(file)
        );
        assert.deepEqual(unexpected, []);
        assert.ok(files.includes("dist/index.mjs") && files.includes("dist/index.d.cts"));
    });

    it("loads every subpath through import and require from node_modules", () => {
        for (const subpath of SUBPATHS) {
            const specifier = `baileysauth${subpath}`;
            const esm = run(process.execPath, [
                "--input-type=module",
                "-e",
                `const m = await import("${specifier}"); process.stdout.write(String(Object.keys(m).length));`,
            ]);
            const cjs = run(process.execPath, [
                "-e",
                `process.stdout.write(String(Object.keys(require("${specifier}")).length));`,
            ]);
            assert.ok(Number(esm) > 0, specifier);
            assert.equal(cjs, esm, specifier);
        }
    });

    const fixture = `
import { BaileysAuthError, memory, useAuthState, type StorageAdapter, type BaileysAuthState } from "baileysauth";
import { runAdapterConformance } from "baileysauth/testing";
import { createSqlAdapter, type SqlDialect } from "baileysauth/sql";
import { mysql, mysqlLegacy } from "baileysauth/mysql";
import { postgres, postgresLegacy } from "baileysauth/postgres";
import { mongodb, mongodbLegacy } from "baileysauth/mongodb";
import { migrateLegacy, type MigrationReport } from "baileysauth/migrate";

const adapter: StorageAdapter = memory();
export const state: Promise<BaileysAuthState> = useAuthState(adapter, { session: "typed" });
export const code: BaileysAuthError["code"] = "CLOSED";
export const factories = [runAdapterConformance, createSqlAdapter, mysql, mysqlLegacy, postgres, postgresLegacy, mongodb, mongodbLegacy];
export const dialectName = (dialect: SqlDialect): string => dialect.name;
export const report: Promise<MigrationReport> = migrateLegacy({ from: mysqlLegacy({ connectionString: "mysql://x" }), to: adapter });
// @ts-expect-error session is required
useAuthState(adapter, {});
`;

    const typecheck = (directory: string, module: "node16" | "preserve", include: string[]) => {
        writeFileSync(
            join(directory, "tsconfig.json"),
            JSON.stringify({
                compilerOptions: {
                    module,
                    moduleResolution: module === "preserve" ? "bundler" : "node16",
                    target: "es2022",
                    strict: true,
                    noEmit: true,
                    skipLibCheck: true,
                    types: ["node"],
                    typeRoots: [join(consumer, "node_modules", "@types")],
                },
                include,
            }),
        );
        try {
            run(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", directory]);
        } catch (error) {
            assert.fail(String((error as { stdout?: string; }).stdout ?? error));
        }
    };

    for (
        const [name, module, extension] of [
            ["node16 ESM", "node16", "mts"],
            ["node16 CommonJS", "node16", "cts"],
            ["bundler", "preserve", "ts"],
        ] as const
    ) {
        it(`type-checks a consumer using ${name} resolution`, () => {
            const directory = join(consumer, `types-${extension}`);
            mkdirSync(directory, { recursive: true });
            writeFileSync(join(directory, `consumer.${extension}`), fixture);
            typecheck(directory, module, [`consumer.${extension}`]);
        });
    }

    it("type-checks the examples against the published package", () => {
        const directory = join(consumer, "examples");
        cpSync(join(root, "examples"), directory, { recursive: true });
        writeFileSync(join(directory, "package.json"), JSON.stringify({ type: "module" }));
        typecheck(directory, "node16", ["*.ts"]);
    });
});
