import { after } from "node:test";
import mysql2, { type PoolOptions } from "mysql2/promise";
import { mysql } from "../../src/mysql";
import { runAdapterConformance } from "../../src/testing";
import { runSqlBehaviour } from "./sql-behaviour";

const config = {
    host: process.env.TEST_MYSQL_HOST ?? "localhost",
    port: Number(process.env.TEST_MYSQL_PORT ?? 3306),
    user: process.env.TEST_MYSQL_USER ?? "root",
    password: process.env.TEST_MYSQL_PASSWORD ?? "password",
    database: process.env.TEST_MYSQL_DATABASE ?? "baileysauth",
};
const table = "it_mysql_conformance";
const admin = mysql2.createPool({ ...config, connectionLimit: 2 });

const killUser = "baileysauth_kill";

after(async () => {
    await admin.query(`DROP TABLE IF EXISTS \`${table}\``);
    await admin.query(`DROP USER IF EXISTS '${killUser}'@'%'`);
    await admin.end();
});

runAdapterConformance("mysql (config)", () => mysql({ config, table }));

runAdapterConformance("mysql (connectionString)", () =>
    mysql({
        connectionString: `mysql://${encodeURIComponent(config.user)}:${encodeURIComponent(
            config.password,
        )}@${config.host}:${config.port}/${config.database}`,
        table,
    }),
);

runSqlBehaviour({
    name: "mysql",
    createAdapter: (name = table) => mysql({ config, table: name }),
    raw: async (sql) => {
        const [rows] = await admin.query(sql);
        return rows as unknown[];
    },
    quote: (name) => `\`${name}\``,
    userPool: (name) => {
        const pool = mysql2.createPool(config);
        return {
            adapter: mysql({ pool, table: name }),
            probe: () => pool.query("SELECT 1"),
            release: () => pool.end(),
        };
    },
    killable: async (name) => {
        const password = "kill-password";
        await admin.query(`CREATE USER IF NOT EXISTS '${killUser}'@'%' IDENTIFIED BY '${password}'`);
        await admin.query(`GRANT ALL ON \`${config.database}\`.* TO '${killUser}'@'%'`);
        return {
            // A fresh caching_sha2_password user needs the server key once; acceptable on the test network only.
            adapter: mysql({
                // Not in the PoolOptions type of older mysql2 releases such as 3.14.
                config: { ...config, user: killUser, password, allowPublicKeyRetrieval: true } as PoolOptions,
                table: name,
            }),
            kill: async () => {
                const [rows] = (await admin.query(
                    "SELECT ID AS id FROM information_schema.PROCESSLIST WHERE USER = ?",
                    [killUser],
                )) as never as [{ id: number }[]];
                for (const { id } of rows) {
                    await admin.query(`KILL ${Number(id)}`);
                }
            },
        };
    },
});
