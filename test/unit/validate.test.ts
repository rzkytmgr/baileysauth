import assert from "node:assert/strict";
import {
    describe,
    it,
} from "node:test";
import { BaileysAuthError } from "../../src/core/errors";
import {
    MAX_SESSION_LENGTH,
    validateIdentifier,
    validateSession,
} from "../../src/core/validate";

const isInvalidOption = (error: unknown) => error instanceof BaileysAuthError && error.code === "INVALID_OPTION";

describe("validateSession", () => {
    it("accepts ordinary session names up to the maximum length", () => {
        assert.equal(validateSession("bot-1"), "bot-1");
        assert.equal(validateSession("62812@s.whatsapp.net"), "62812@s.whatsapp.net");
        assert.equal(validateSession("s".repeat(MAX_SESSION_LENGTH)), "s".repeat(MAX_SESSION_LENGTH));
    });

    it("rejects empty, too long, non-string and control-character names", () => {
        for (const session of ["", "s".repeat(MAX_SESSION_LENGTH + 1), 42, undefined, null, "bad\nname", "nul\u0000"]) {
            assert.throws(
                () => validateSession(session),
                isInvalidOption,
                `expected ${JSON.stringify(session)} to fail`,
            );
        }
    });
});

describe("validateIdentifier", () => {
    it("accepts safe table and collection names", () => {
        for (const name of ["baileys_auth", "_private", "Auth2", "a".repeat(63)]) {
            assert.equal(validateIdentifier(name), name);
        }
    });

    it("rejects names that could break or inject into a query", () => {
        for (
            const name of [
                "",
                "1table",
                "auth-store",
                "auth store",
                "auth`; DROP TABLE x; --",
                "a\"b",
                "a".repeat(64),
                7,
            ]
        ) {
            assert.throws(() => validateIdentifier(name), isInvalidOption, `expected ${JSON.stringify(name)} to fail`);
        }
    });

    it("names the offending option in the message", () => {
        assert.throws(() => validateIdentifier("bad-name", "collection"), /"collection"/);
    });
});
