import { BaileysAuthError } from "../core/errors";
import type {
    ClearOptions,
    RecordType,
    StorageAdapter,
    WriteBatch,
} from "../core/types";

const recordKey = (type: RecordType, id: string) => `${type}\u0000${id}`;

export const memory = (): StorageAdapter => {
    const sessions = new Map<string, Map<string, { type: RecordType; id: string; value: string; }>>();
    let closed = false;

    const assertOpen = () => {
        if (closed) {
            throw new BaileysAuthError("CLOSED", "The memory adapter is closed");
        }
    };

    const records = (session: string) => {
        let entries = sessions.get(session);
        if (!entries) {
            entries = new Map();
            sessions.set(session, entries);
        }
        return entries;
    };

    const snapshot = (session: string, type: RecordType) => {
        assertOpen();
        return [...(sessions.get(session)?.values() ?? [])].filter((entry) => entry.type === type);
    };

    return {
        name: "memory",

        init: async () => {
            assertOpen();
        },

        get: async (session, type, ids) => {
            assertOpen();
            const entries = sessions.get(session);
            const result = new Map<string, string>();
            for (const id of ids) {
                const entry = entries?.get(recordKey(type, id));
                if (entry) {
                    result.set(id, entry.value);
                }
            }
            return result;
        },

        write: async (session, batch: WriteBatch) => {
            assertOpen();
            const entries = records(session);
            for (const ref of batch.delete) {
                entries.delete(recordKey(ref.type, ref.id));
            }
            for (const record of batch.upsert) {
                entries.set(recordKey(record.type, record.id), { ...record });
            }
        },

        listIds: async function*(session, type) {
            for (const entry of snapshot(session, type)) {
                yield entry.id;
            }
        },

        list: async function*(session, type) {
            for (const entry of snapshot(session, type)) {
                yield [entry.id, entry.value] as const;
            }
        },

        clear: async (session, options?: ClearOptions) => {
            assertOpen();
            const entries = sessions.get(session);
            if (!entries) {
                return;
            }
            const preserved = new Set(options?.preserveTypes ?? []);
            for (const [key, entry] of entries) {
                if (!preserved.has(entry.type)) {
                    entries.delete(key);
                }
            }
        },

        close: async () => {
            closed = true;
            sessions.clear();
        },
    };
};
