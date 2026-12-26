import { migrateLegacy } from "baileysauth/migrate";
import { mysqlLegacy } from "baileysauth/mysql";
import { postgres } from "baileysauth/postgres";

// Reads the baileysauth v1/v2 table (only SELECTs) and writes into the new store,
// here moving from MySQL to PostgreSQL. Stop the bots before running it.
const from = mysqlLegacy({ connectionString: process.env.OLD_MYSQL_URL ?? "mysql://localhost/bot" });
const to = postgres({ connectionString: process.env.DATABASE_URL ?? "postgres://localhost/bot" });

try {
    const dryRun = await migrateLegacy({ from, to, dryRun: true });
    console.table(
        dryRun.sessions.map(({ session, status, counts, warnings }) => ({
            session,
            status,
            ...counts,
            warnings: warnings.length,
        })),
    );
    if (dryRun.sessions.some((session) => session.status === "failed")) {
        throw new Error("Fix the failed sessions before migrating");
    }

    const report = await migrateLegacy({ from, to });
    for (const session of report.sessions) {
        console.log(session.session, session.status, session.verified ? "verified" : "NOT verified", session.warnings);
    }
} finally {
    await Promise.all([from.close(), to.close()]);
}
