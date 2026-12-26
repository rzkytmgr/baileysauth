import makeWASocket from "baileys";
import { useAuthState } from "baileysauth";
import { mongodb } from "baileysauth/mongodb";

// Batches are written in a transaction when the server is a replica set or a sharded cluster.
const adapter = mongodb({
    uri: process.env.MONGODB_URI ?? "mongodb://localhost:27017/bot",
    collection: "whatsapp_auth",
});

const { state, saveCreds } = await useAuthState(adapter, { session: "my-bot" });
const sock = makeWASocket({ auth: state });
sock.ev.on("creds.update", saveCreds);

process.once("SIGINT", async () => {
    await sock.end(undefined);
    await adapter.close();
});
