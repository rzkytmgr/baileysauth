import {
    BufferJSON,
    proto,
} from "baileys";
import { BaileysAuthError } from "./errors";
import type { RecordType } from "./types";

export const serialize = (value: unknown): string => {
    try {
        return JSON.stringify(value, BufferJSON.replacer);
    } catch (error) {
        throw new BaileysAuthError("SERIALIZATION", "Failed to serialize a record", { cause: error });
    }
};

export const deserialize = <T = unknown>(type: RecordType, raw: string): T => {
    let value: unknown;
    try {
        value = JSON.parse(raw, BufferJSON.reviver);
    } catch (error) {
        throw new BaileysAuthError("SERIALIZATION", `Failed to deserialize a "${type}" record`, { cause: error });
    }

    if (type === "app-state-sync-key" && value) {
        return proto.Message.AppStateSyncKeyData.fromObject(value) as T;
    }
    return value as T;
};
