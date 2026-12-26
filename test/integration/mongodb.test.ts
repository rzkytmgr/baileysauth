import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
    after,
    describe,
    it,
} from "node:test";
import { MongoClient } from "mongodb";
import { BaileysAuthError } from "../../src/core/errors";
import type { StorageAdapter } from "../../src/core/types";
import { mongodb } from "../../src/mongodb";
import { runAdapterConformance } from "../../src/testing";

const user = encodeURIComponent(process.env.TEST_MONGO_USER ?? "mongo");
const password = encodeURIComponent(process.env.TEST_MONGO_PASSWORD ?? "password");
const standaloneUri = `mongodb://${user}:${password}@${process.env.TEST_MONGO_HOST ?? "localhost"}:${
    process.env.TEST_MONGO_PORT ?? 27017
}/baileysauth?authSource=admin`;
const replicaSetUri = `mongodb://${process.env.TEST_MONGO_RS_HOST ?? "localhost"}:${
    process.env.TEST_MONGO_RS_PORT ?? 27017
}/baileysauth?replicaSet=rs0`;

const collection = "it_mongodb_conformance";
const clients: MongoClient[] = [];
const track = (client: MongoClient) => {
    clients.push(client);
    return client;
};
const adapters: StorageAdapter[] = [];
const own = (adapter: StorageAdapter) => {
    adapters.push(adapter);
    return adapter;
};

after(async () => {
    await Promise.allSettled(adapters.map((adapter) => adapter.close()));
    for (const uri of [standaloneUri, replicaSetUri]) {
        const client = new MongoClient(uri);
        await client.db().dropDatabase();
        await client.close();
    }
    await Promise.all(clients.map((client) => client.close()));
});

const hasCode = (code: BaileysAuthError["code"]) => (error: unknown) =>
    error instanceof BaileysAuthError && error.code === code;

runAdapterConformance("mongodb (standalone)", () => mongodb({ uri: standaloneUri, collection }));
runAdapterConformance("mongodb (replica set)", () => mongodb({ uri: replicaSetUri, collection }));

for (
    const [mode, uri, transactional] of [["standalone", standaloneUri, false], [
        "replica set",
        replicaSetUri,
        true,
    ]] as const
) {
    describe(`mongodb (${mode}) specifics`, () => {
        it(transactional ? "writes a batch inside a transaction" : "writes a batch without a transaction", async () => {
            const commands: string[] = [];
            const client = track(new MongoClient(uri, { monitorCommands: true }));
            client.on("commandStarted", (event) => commands.push(event.commandName));
            const adapter = own(mongodb({ client, collection }));
            await adapter.init();

            await adapter.write(randomUUID(), {
                upsert: [{ type: "session", id: "a", value: "1" }],
                delete: [{ type: "session", id: "b" }],
            });

            assert.equal(commands.includes("commitTransaction"), transactional);
            await adapter.close();
        });

        it("does not close a client it was given", async () => {
            const client = track(new MongoClient(uri));
            const adapter = own(mongodb({ client, collection }));
            await adapter.init();
            await adapter.close();
            await assert.doesNotReject(client.db().command({ ping: 1 }));
        });

        it("stores a multi-megabyte value", async () => {
            const adapter = own(mongodb({ uri, collection }));
            await adapter.init();
            const session = randomUUID();
            const value = "v".repeat(6 * 1024 * 1024);
            await adapter.write(session, { upsert: [{ type: "session", id: "big", value }], delete: [] });
            assert.equal((await adapter.get(session, "session", ["big"])).get("big")?.length, value.length);
            await adapter.clear(session);
            await adapter.close();
        });

        it("initializes one new collection from many adapters at once", async () => {
            const name = `it_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
            const many = Array.from({ length: 5 }, () => own(mongodb({ uri, collection: name })));
            await Promise.all(many.map((adapter) => adapter.init()));

            const client = track(new MongoClient(uri));
            assert.equal(await client.db().collection(name).countDocuments({ type: "meta" }), 1);
        });

        it("refuses a collection holding baileysauth v2 documents", async () => {
            const name = `it_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
            const client = track(new MongoClient(uri));
            await client.db().collection(name).insertOne({ session: "old", identifier: "creds", value: "{}" });

            const adapter = own(mongodb({ client, collection: name }));
            await assert.rejects(adapter.init(), hasCode("INCOMPATIBLE_SCHEMA"));
        });
    });
}
