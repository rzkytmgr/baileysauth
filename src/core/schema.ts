export const SCHEMA_VERSION = 1;
export const DEFAULT_STORE_NAME = "baileys_auth";

// The empty session can never be used by callers (validateSession rejects it), so this record
// stays invisible to get, list and clear.
export const VERSION_RECORD = { session: "", type: "meta", id: "schema_version" } as const;
