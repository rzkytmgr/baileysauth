import makeWASocket from "baileys";
import { useAuthState } from "baileysauth";
import { mysql } from "baileysauth/mysql";
import mysql2 from "mysql2/promise";

// Your own pool: baileysauth uses it but never closes it.
const pool = mysql2.createPool({
    host: process.env.MYSQL_HOST ?? "localhost",
    user: process.env.MYSQL_USER ?? "root",
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE ?? "bot",
    connectionLimit: 10,
});
const adapter = mysql({ pool, table: "whatsapp_auth" });

// One adapter serves any number of sessions.
for (const session of ["sales-bot", "support-bot"]) {
    const { state, saveCreds } = await useAuthState(adapter, { session });
    const sock = makeWASocket({ auth: state });
    sock.ev.on("creds.update", saveCreds);
}
