import { BaileysAuthError } from "./errors";

export const MAX_SESSION_LENGTH = 128;

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export const validateSession = (session: unknown): string => {
    if (typeof session !== "string" || session.length === 0 || session.length > MAX_SESSION_LENGTH) {
        throw new BaileysAuthError(
            "INVALID_OPTION",
            `"session" must be a string of 1 to ${MAX_SESSION_LENGTH} characters`,
        );
    }
    if (CONTROL_CHARACTERS.test(session)) {
        throw new BaileysAuthError("INVALID_OPTION", `"session" must not contain control characters`);
    }
    return session;
};

export const validateIdentifier = (name: unknown, option = "table"): string => {
    if (typeof name !== "string" || !IDENTIFIER_PATTERN.test(name)) {
        throw new BaileysAuthError(
            "INVALID_OPTION",
            `"${option}" must match ${IDENTIFIER_PATTERN} (letters, digits and underscores, at most 63 characters)`,
        );
    }
    return name;
};
