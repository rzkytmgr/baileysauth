import assert from "node:assert/strict";
import {
    describe,
    it,
} from "node:test";
import { proto } from "baileys";
import { BaileysAuthError } from "../../src/core/errors";
import {
    deserialize,
    serialize,
} from "../../src/core/serializer";

describe("serializer", () => {
    it("round-trips Buffer and Uint8Array values as Buffers", () => {
        const raw = serialize({ buffer: Buffer.from([1, 2, 3]), bytes: Uint8Array.from([4, 5, 6]), text: "ok" });
        const value = deserialize<{ buffer: Buffer; bytes: Buffer; text: string; }>("session", raw);

        assert.ok(Buffer.isBuffer(value.buffer));
        assert.deepEqual([...value.buffer], [1, 2, 3]);
        assert.ok(Buffer.isBuffer(value.bytes));
        assert.deepEqual([...value.bytes], [4, 5, 6]);
        assert.equal(value.text, "ok");
    });

    it("stores binary data as base64 text", () => {
        assert.equal(serialize(Buffer.from("hi")), JSON.stringify({ type: "Buffer", data: "aGk=" }));
    });

    it("normalizes app-state-sync-key records into protobuf messages", () => {
        const raw = serialize({ keyData: Uint8Array.from([9, 8, 7]), timestamp: 1700000000 });
        const value = deserialize<proto.Message.IAppStateSyncKeyData>("app-state-sync-key", raw);

        assert.ok(value instanceof proto.Message.AppStateSyncKeyData);
        assert.deepEqual([...value.keyData!], [9, 8, 7]);
    });

    it("keeps null app-state-sync-key values as null", () => {
        assert.equal(deserialize("app-state-sync-key", "null"), null);
    });

    it("reports malformed records as SERIALIZATION errors", () => {
        assert.throws(
            () => deserialize("session", "{not json"),
            (error) => error instanceof BaileysAuthError && error.code === "SERIALIZATION",
        );
    });

    it("reports values that cannot be serialized as SERIALIZATION errors", () => {
        const circular: Record<string, unknown> = {};
        circular.self = circular;
        assert.throws(
            () => serialize(circular),
            (error) => error instanceof BaileysAuthError && error.code === "SERIALIZATION",
        );
    });
});
