import type { SignalDataType } from "../core/types";

const SIGNAL_TYPES: ReadonlySet<string> = new Set<SignalDataType>([
    "pre-key",
    "session",
    "sender-key",
    "sender-key-memory",
    "app-state-sync-key",
    "app-state-sync-version",
    "lid-mapping",
    "device-list",
    "tctoken",
    "identity-key",
    "message-secret",
]);

export const LEGACY_CREDS_IDENTIFIER = "creds";
export const LEGACY_DEFAULT_STORE_NAME = "baileys_session";

/** v1/v2 stored keys as `${type}_${id}`; no Baileys type contains "_", so the first one splits them. */
export const parseLegacyIdentifier = (identifier: string): { type: SignalDataType; id: string; } | undefined => {
    const separator = identifier.indexOf("_");
    if (separator <= 0 || separator === identifier.length - 1) {
        return undefined;
    }
    const type = identifier.slice(0, separator);
    if (!SIGNAL_TYPES.has(type)) {
        return undefined;
    }
    return { type: type as SignalDataType, id: identifier.slice(separator + 1) };
};

// Mirrors the v1/v2 BufferReviver, which also accepted { buffer: true, value } and byte arrays.
const legacyReviver = (_key: string, value: unknown) => {
    if (typeof value === "object" && value !== null) {
        const candidate = value as { buffer?: unknown; type?: unknown; data?: unknown; value?: unknown; };
        if (candidate.buffer === true || candidate.type === "Buffer") {
            const data = candidate.data ?? candidate.value;
            return typeof data === "string" ? Buffer.from(data, "base64") : Buffer.from((data as number[]) ?? []);
        }
    }
    return value;
};

export const parseLegacyValue = (raw: string): unknown => JSON.parse(raw, legacyReviver);
