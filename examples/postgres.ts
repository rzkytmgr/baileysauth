import makeWASocket, { DisconnectReason } from "baileys";
import { useAuthState } from "baileysauth";
import { postgres } from "baileysauth/postgres";

const adapter = postgres({ connectionString: process.env.DATABASE_URL ?? "postgres://localhost/bot" });

const start = async () => {
    const { state, saveCreds, clear } = await useAuthState(adapter, { session: "my-bot" });
    const sock = makeWASocket({ auth: state });

    sock.ev.on("creds.update", saveCreds);
    sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
        if (qr) {
            console.log("Scan this QR code with WhatsApp:", qr);
        }
        if (connection !== "close") {
            return;
        }
        const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number; }; } | undefined)?.output
            ?.statusCode;
        if (statusCode === DisconnectReason.loggedOut) {
            await clear();
            await adapter.close();
            return;
        }
        await start();
    });
};

await start();
