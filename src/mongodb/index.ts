import {
    MongoClient,
    type AnyBulkWriteOperation,
    type Collection,
} from "mongodb";
import { BaileysAuthError } from "../core/errors";
import {
    DEFAULT_STORE_NAME,
    SCHEMA_VERSION,
    VERSION_RECORD,
} from "../core/schema";
import type {
    ClearOptions,
    StorageAdapter,
    WriteBatch,
} from "../core/types";
import { validateIdentifier } from "../core/validate";
import { chunk } from "../sql/chunk";

interface RecordDocument {
    session: string;
    type: string;
    id: string;
    value: string;
}

type ClientSource =
    | { uri: string; client?: never; }
    | { client: MongoClient; uri?: never; };

export type MongoDBAdapterOptions = ClientSource & {
    /** Defaults to the database named in the connection string. */
    database?: string;
    /** Defaults to "baileys_auth". */
    collection?: string;
};

const IDS_PER_QUERY = 1000;

const resolveClient = (options: Partial<{ uri: string; client: MongoClient; }>) => {
    const provided = [options.uri, options.client].filter((value) => value !== undefined);
    if (provided.length !== 1) {
        throw new BaileysAuthError("INVALID_OPTION", `The mongodb adapter needs exactly one of "uri" or "client"`);
    }
    if (options.client !== undefined) {
        return { client: options.client, owned: false };
    }
    if (typeof options.uri !== "string" || options.uri.length === 0) {
        throw new BaileysAuthError("INVALID_OPTION", `"uri" must be a non-empty string`);
    }
    return { client: new MongoClient(options.uri), owned: true };
};

export const mongodb = (options: MongoDBAdapterOptions): StorageAdapter => {
    const collectionName = validateIdentifier(options.collection ?? DEFAULT_STORE_NAME, "collection");
    const { client, owned } = resolveClient(options);
    const collection: Collection<RecordDocument> = client.db(options.database).collection(collectionName);
    let supportsTransactions = false;
    let closed = false;

    const assertOpen = () => {
        if (closed) {
            throw new BaileysAuthError("CLOSED", "The mongodb adapter is closed");
        }
    };

    const ensureVersion = async () => {
        const record = await collection.findOne({ ...VERSION_RECORD }, { projection: { _id: 0, value: 1 } });
        if (record === null) {
            await collection.updateOne(
                { ...VERSION_RECORD },
                { $setOnInsert: { value: String(SCHEMA_VERSION) } },
                { upsert: true },
            );
            return;
        }
        const version = Number(record.value);
        if (!Number.isInteger(version) || version > SCHEMA_VERSION) {
            throw new BaileysAuthError(
                "INCOMPATIBLE_SCHEMA",
                `Collection "${collectionName}" uses schema version ${record.value}, this baileysauth release supports up to ${SCHEMA_VERSION}`,
            );
        }
    };

    return {
        name: "mongodb",

        init: async () => {
            assertOpen();
            if (owned) {
                await client.connect();
            }
            const legacy = await collection.findOne({ identifier: { $exists: true } } as object);
            if (legacy !== null) {
                throw new BaileysAuthError(
                    "INCOMPATIBLE_SCHEMA",
                    `Collection "${collectionName}" holds baileysauth v2 documents, which need a migration`,
                );
            }
            await collection.createIndex(
                { session: 1, type: 1, id: 1 },
                { unique: true, name: "baileysauth_session_type_id" },
            );
            const hello = await client.db("admin").command({ hello: 1 });
            supportsTransactions = typeof hello.setName === "string" || hello.msg === "isdbgrid";
            await ensureVersion();
        },

        get: async (session, type, ids) => {
            assertOpen();
            const result = new Map<string, string>();
            for (const part of chunk(ids, { maxItems: IDS_PER_QUERY })) {
                const documents = collection.find(
                    { session, type, id: { $in: part } },
                    { projection: { _id: 0, id: 1, value: 1 } },
                );
                for await (const document of documents) {
                    result.set(document.id, document.value);
                }
            }
            return result;
        },

        write: async (session, batch: WriteBatch) => {
            assertOpen();
            const operations: AnyBulkWriteOperation<RecordDocument>[] = [
                ...batch.delete.map(({ type, id }) => ({ deleteOne: { filter: { session, type, id } } })),
                ...batch.upsert.map(({ type, id, value }) => ({
                    updateOne: { filter: { session, type, id }, update: { $set: { value } }, upsert: true },
                })),
            ];
            if (operations.length === 0) {
                return;
            }
            // Standalone servers have no transactions: there each document is written atomically,
            // but not the batch as a whole.
            if (!supportsTransactions) {
                await collection.bulkWrite(operations, { ordered: true });
                return;
            }
            await client.withSession((clientSession) =>
                clientSession.withTransaction(() =>
                    collection.bulkWrite(operations, { ordered: true, session: clientSession })
                )
            );
        },

        listIds: async function*(session, type) {
            assertOpen();
            const documents = collection.find({ session, type }, { projection: { _id: 0, id: 1 } }).sort({ id: 1 });
            for await (const document of documents) {
                yield document.id;
            }
        },

        list: async function*(session, type) {
            assertOpen();
            const documents = collection
                .find({ session, type }, { projection: { _id: 0, id: 1, value: 1 } })
                .sort({ id: 1 });
            for await (const document of documents) {
                yield [document.id, document.value] as const;
            }
        },

        clear: async (session, clearOptions?: ClearOptions) => {
            assertOpen();
            const preserved = clearOptions?.preserveTypes ?? [];
            await collection.deleteMany(
                preserved.length > 0 ? { session, type: { $nin: [...preserved] } } : { session },
            );
        },

        close: async () => {
            if (closed) {
                return;
            }
            closed = true;
            if (owned) {
                await client.close();
            }
        },
    };
};
