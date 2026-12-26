import type {
    AuthenticationCreds,
    SignalDataSet,
    SignalDataTypeMap,
    SignalKeyStore,
} from "baileys";

export type SignalDataType = keyof SignalDataTypeMap;

export const CREDS_TYPE = "creds";
export const CREDS_ID = "creds";

export type RecordType = SignalDataType | typeof CREDS_TYPE;

export interface StoredRecord {
    type: RecordType;
    id: string;
    value: string;
}

export interface StoredRecordRef {
    type: RecordType;
    id: string;
}

export interface WriteBatch {
    upsert: readonly StoredRecord[];
    delete: readonly StoredRecordRef[];
}

export interface ClearOptions {
    preserveTypes?: readonly RecordType[];
}

/**
 * Adapters only move serialized strings; serialization and Baileys semantics live in the core.
 * Methods take the session so one adapter (and its pool) can serve many sessions.
 */
export interface StorageAdapter {
    readonly name: string;
    /** Must be idempotent. */
    init(): Promise<void>;
    /** Ids that do not exist are absent from the map. */
    get(session: string, type: RecordType, ids: readonly string[]): Promise<Map<string, string>>;
    /** Must apply the whole batch atomically. */
    write(session: string, batch: WriteBatch): Promise<void>;
    listIds(session: string, type: RecordType): AsyncIterable<string>;
    list(session: string, type: RecordType): AsyncIterable<readonly [id: string, value: string]>;
    clear(session: string, options?: ClearOptions): Promise<void>;
    /** Must be idempotent; later calls on the adapter must fail with a CLOSED error. */
    close(): Promise<void>;
}

/** Structurally compatible with pino and the Baileys logger. */
export interface Logger {
    trace(obj: unknown, msg?: string): void;
    debug(obj: unknown, msg?: string): void;
    warn(obj: unknown, msg?: string): void;
}

export interface AuthStateOptions {
    /** 1 to 128 characters, no control characters. */
    session: string;
    logger?: Logger;
}

export interface BaileysAuthKeyStore extends SignalKeyStore {
    get<T extends SignalDataType>(type: T, ids: string[]): Promise<{ [id: string]: SignalDataTypeMap[T]; }>;
    set(data: SignalDataSet): Promise<void>;
    /** Keeps the credentials. */
    clear(): Promise<void>;
    list<T extends SignalDataType>(type: T): AsyncIterable<readonly [id: string, value: SignalDataTypeMap[T]]>;
    listIds<T extends SignalDataType>(type: T): AsyncIterable<string>;
}

export interface BaileysAuthState {
    state: {
        creds: AuthenticationCreds;
        keys: BaileysAuthKeyStore;
    };
    saveCreds: () => Promise<void>;
    /** Also deletes the credentials. */
    clear: () => Promise<void>;
}
