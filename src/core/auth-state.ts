import {
    initAuthCreds,
    type AuthenticationCreds,
    type SignalDataSet,
    type SignalDataTypeMap,
} from "baileys";
import {
    BaileysAuthError,
    isBaileysAuthError,
} from "./errors";
import {
    deserialize,
    serialize,
} from "./serializer";
import {
    CREDS_ID,
    CREDS_TYPE,
    type AuthStateOptions,
    type BaileysAuthKeyStore,
    type BaileysAuthState,
    type SignalDataType,
    type StorageAdapter,
    type StoredRecord,
    type StoredRecordRef,
} from "./types";
import { validateSession } from "./validate";

const ADAPTER_METHODS = ["init", "get", "write", "listIds", "list", "clear", "close"] as const;

const initializations = new WeakMap<StorageAdapter, Promise<void>>();

const assertAdapter = (adapter: unknown): StorageAdapter => {
    const candidate = adapter as Partial<Record<string, unknown>> | null | undefined;
    const missing = ADAPTER_METHODS.filter((method) => typeof candidate?.[method] !== "function");
    if (missing.length > 0) {
        throw new BaileysAuthError("INVALID_OPTION", `The storage adapter is missing: ${missing.join(", ")}`);
    }
    return adapter as StorageAdapter;
};

const toAdapterError = (adapter: StorageAdapter, operation: string, error: unknown) =>
    isBaileysAuthError(error)
        ? error
        : new BaileysAuthError("ADAPTER_FAILURE", `${adapter.name} adapter failed to ${operation}`, { cause: error });

const guard = async <T>(adapter: StorageAdapter, operation: string, run: () => Promise<T>): Promise<T> => {
    try {
        return await run();
    } catch (error) {
        throw toAdapterError(adapter, operation, error);
    }
};

async function* guardIterable<T>(
    adapter: StorageAdapter,
    operation: string,
    open: () => AsyncIterable<T>,
): AsyncGenerator<T> {
    try {
        yield* open();
    } catch (error) {
        throw toAdapterError(adapter, operation, error);
    }
}

const ensureInitialized = (adapter: StorageAdapter): Promise<void> => {
    let pending = initializations.get(adapter);
    if (!pending) {
        pending = guard(adapter, "initialize", () => adapter.init());
        initializations.set(adapter, pending);
        pending.catch(() => initializations.delete(adapter));
    }
    return pending;
};

const toWriteBatch = (data: SignalDataSet) => {
    const upsert: StoredRecord[] = [];
    const remove: StoredRecordRef[] = [];

    for (const type of Object.keys(data) as SignalDataType[]) {
        const records = data[type];
        if (!records) {
            continue;
        }
        for (const [id, value] of Object.entries(records)) {
            if (value === null || value === undefined) {
                remove.push({ type, id });
            } else {
                upsert.push({ type, id, value: serialize(value) });
            }
        }
    }

    return { upsert, delete: remove };
};

export const useAuthState = async (adapter: StorageAdapter, options: AuthStateOptions): Promise<BaileysAuthState> => {
    const store = assertAdapter(adapter);
    const session = validateSession(options?.session);
    const logger = options.logger;

    await ensureInitialized(store);

    const readCreds = async (): Promise<AuthenticationCreds | undefined> => {
        const rows = await guard(store, "read credentials", () => store.get(session, CREDS_TYPE, [CREDS_ID]));
        const raw = rows.get(CREDS_ID);
        return raw === undefined ? undefined : deserialize<AuthenticationCreds>(CREDS_TYPE, raw);
    };

    const creds = await readCreds() ?? initAuthCreds();

    const keys: BaileysAuthKeyStore = {
        get: async <T extends SignalDataType>(type: T, ids: string[]) => {
            const result: { [id: string]: SignalDataTypeMap[T]; } = {};
            const uniqueIds = [...new Set(ids)];
            if (uniqueIds.length === 0) {
                return result;
            }

            const rows = await guard(store, `read "${type}" keys`, () => store.get(session, type, uniqueIds));
            for (const [id, raw] of rows) {
                result[id] = deserialize<SignalDataTypeMap[T]>(type, raw);
            }
            return result;
        },

        set: async (data: SignalDataSet) => {
            const batch = toWriteBatch(data);
            if (batch.upsert.length === 0 && batch.delete.length === 0) {
                return;
            }
            logger?.trace({ session, upsert: batch.upsert.length, delete: batch.delete.length }, "writing keys");
            await guard(store, "write keys", () => store.write(session, batch));
        },

        clear: async () => {
            logger?.debug({ session }, "clearing signal keys");
            await guard(store, "clear keys", () => store.clear(session, { preserveTypes: [CREDS_TYPE] }));
        },

        list: async function*<T extends SignalDataType>(type: T) {
            const rows = guardIterable(store, `list "${type}" keys`, () => store.list(session, type));
            for await (const [id, raw] of rows) {
                yield [id, deserialize<SignalDataTypeMap[T]>(type, raw)] as const;
            }
        },

        listIds: <T extends SignalDataType>(type: T) =>
            guardIterable(store, `list "${type}" ids`, () => store.listIds(session, type)),
    };

    return {
        state: { creds, keys },
        saveCreds: async () => {
            const record: StoredRecord = { type: CREDS_TYPE, id: CREDS_ID, value: serialize(creds) };
            await guard(store, "save credentials", () => store.write(session, { upsert: [record], delete: [] }));
        },
        clear: async () => {
            logger?.debug({ session }, "clearing session");
            await guard(store, "clear the session", () => store.clear(session));
        },
    };
};
