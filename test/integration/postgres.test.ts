import { after } from "node:test";
import pg from "pg";
import { postgres } from "../../src/postgres";
import { runAdapterConformance } from "../../src/testing";
import { runSqlBehaviour } from "./sql-behaviour";

const config = {
    host: process.env.TEST_PG_HOST ?? "localhost",
    port: Number(process.env.TEST_PG_PORT ?? 5432),
    user: process.env.TEST_PG_USER ?? "postgres",
    password: process.env.TEST_PG_PASSWORD ?? "password",
    database: process.env.TEST_PG_DATABASE ?? "postgres",
};
const table = "it_postgres_conformance";
const admin = new pg.Pool({ ...config, max: 2 });

after(async () => {
    await admin.query(`DROP TABLE IF EXISTS "${table}"`);
    await admin.end();
});

runAdapterConformance("postgres (config)", () => postgres({ config, table }));

runAdapterConformance("postgres (connectionString)", () =>
    postgres({
        connectionString: `postgres://${encodeURIComponent(config.user)}:${encodeURIComponent(
            config.password,
        )}@${config.host}:${config.port}/${config.database}`,
        table,
    }),
);

runSqlBehaviour({
    name: "postgres",
    createAdapter: (name = table) => postgres({ config, table: name }),
    raw: async (sql) => (await admin.query(sql)).rows,
    quote: (name) => `"${name}"`,
    userPool: (name) => {
        const pool = new pg.Pool(config);
        return {
            adapter: postgres({ pool, table: name }),
            probe: () => pool.query("SELECT 1"),
            release: () => pool.end(),
        };
    },
    killable: async (name) => {
        const applicationName = `kill_${name}`;
        return {
            adapter: postgres({ config: { ...config, application_name: applicationName }, table: name }),
            kill: async () => {
                await admin.query(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1",
                    [applicationName],
                );
            },
        };
    },
});
