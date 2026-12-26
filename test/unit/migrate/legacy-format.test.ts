import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseLegacyIdentifier, parseLegacyValue } from "../../../src/migrate/legacy-format";

describe("parseLegacyIdentifier", () => {
    it("splits type and id at the first underscore", () => {
        assert.deepEqual(parseLegacyIdentifier("pre-key_12"), { type: "pre-key", id: "12" });
        assert.deepEqual(parseLegacyIdentifier("session_628123@s.whatsapp.net.0"), {
            type: "session",
            id: "628123@s.whatsapp.net.0",
        });
        assert.deepEqual(parseLegacyIdentifier("sender-key-memory_group_with_underscores@g.us"), {
            type: "sender-key-memory",
            id: "group_with_underscores@g.us",
        });
        assert.deepEqual(parseLegacyIdentifier("app-state-sync-key_AAAAAA=="), {
            type: "app-state-sync-key",
            id: "AAAAAA==",
        });
    });

    it("rejects unknown types and malformed identifiers", () => {
        for (const identifier of ["creds", "unknown_1", "_1", "session_", "session", ""]) {
            assert.equal(parseLegacyIdentifier(identifier), undefined, identifier);
        }
    });
});

describe("parseLegacyValue", () => {
    it("revives every Buffer shape the v1/v2 reviver accepted", () => {
        const value = parseLegacyValue(
            JSON.stringify({
                base64: { type: "Buffer", data: Buffer.from([1, 2, 3]).toString("base64") },
                legacy: { buffer: true, value: Buffer.from([4, 5]).toString("base64") },
                array: { type: "Buffer", data: [6, 7] },
                text: "keep",
            }),
        ) as Record<string, unknown>;

        assert.deepEqual(value.base64, Buffer.from([1, 2, 3]));
        assert.deepEqual(value.legacy, Buffer.from([4, 5]));
        assert.deepEqual(value.array, Buffer.from([6, 7]));
        assert.equal(value.text, "keep");
    });
});
