import { after } from "node:test";
import mysql2 from "mysql2/promise";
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

after(async () => {
    await admin.query(`DROP TABLE IF EXISTS \`${table}\``);
    await admin.end();
});

runAdapterConformance("mysql (config)", () => mysql({ config, table }));

runAdapterConformance("mysql (connectionString)", () =>
    mysql({
        connectionString: `mysql://${encodeURIComponent(config.user)}:${
            encodeURIComponent(config.password)
        }@${config.host}:${config.port}/${config.database}`,
        table,
    }));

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
});
