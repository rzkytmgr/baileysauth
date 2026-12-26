export { memory } from "./adapters/memory";
export { useAuthState } from "./core/auth-state";
export {
    BaileysAuthError,
    isBaileysAuthError,
    type BaileysAuthErrorCode,
} from "./core/errors";
export {
    CREDS_ID,
    CREDS_TYPE,
    type AuthStateOptions,
    type BaileysAuthKeyStore,
    type BaileysAuthState,
    type ClearOptions,
    type Logger,
    type RecordType,
    type SignalDataType,
    type StorageAdapter,
    type StoredRecord,
    type StoredRecordRef,
    type WriteBatch,
} from "./core/types";
export {
    MAX_SESSION_LENGTH,
    validateIdentifier,
} from "./core/validate";
