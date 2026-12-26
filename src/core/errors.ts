export type BaileysAuthErrorCode =
    | "INVALID_OPTION"
    | "ADAPTER_FAILURE"
    | "SERIALIZATION"
    | "INCOMPATIBLE_SCHEMA"
    | "CLOSED";

export class BaileysAuthError extends Error {
    override readonly name = "BaileysAuthError";
    readonly code: BaileysAuthErrorCode;

    constructor(code: BaileysAuthErrorCode, message: string, options?: { cause?: unknown; }) {
        super(message, options);
        this.code = code;
    }
}

export const isBaileysAuthError = (error: unknown): error is BaileysAuthError => error instanceof BaileysAuthError;
