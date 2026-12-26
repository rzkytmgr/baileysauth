import { defineConfig } from "tsdown";

export default defineConfig({
    entry: {
        index: "src/index.ts",
        "testing/index": "src/testing/index.ts",
        "sql/index": "src/sql/index.ts",
        "mysql/index": "src/mysql/index.ts",
        "postgres/index": "src/postgres/index.ts",
        "mongodb/index": "src/mongodb/index.ts",
        "migrate/index": "src/migrate/index.ts",
    },
    format: ["esm", "cjs"],
    platform: "node",
    target: "node22.13",
    dts: true,
    clean: true,
    sourcemap: false,
    publint: true,
});
