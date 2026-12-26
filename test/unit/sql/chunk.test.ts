import assert from "node:assert/strict";
import {
    describe,
    it,
} from "node:test";
import { chunk } from "../../../src/sql/chunk";

describe("chunk", () => {
    it("splits by item count", () => {
        assert.deepEqual(chunk([1, 2, 3, 4, 5], { maxItems: 2 }), [[1, 2], [3, 4], [5]]);
    });

    it("returns no chunks for no items", () => {
        assert.deepEqual(chunk([], { maxItems: 3 }), []);
    });

    it("splits by accumulated size", () => {
        const items = ["aaaa", "bb", "cc", "dddd", "e"];
        assert.deepEqual(chunk(items, { maxItems: 10, maxBytes: 4, sizeOf: (item) => item.length }), [
            ["aaaa"],
            ["bb", "cc"],
            ["dddd"],
            ["e"],
        ]);
    });

    it("gives an oversized item a chunk of its own", () => {
        const items = ["a", "xxxxxxxx", "b"];
        assert.deepEqual(chunk(items, { maxItems: 10, maxBytes: 4, sizeOf: (item) => item.length }), [
            ["a"],
            ["xxxxxxxx"],
            ["b"],
        ]);
    });

    it("treats a limit below one as one", () => {
        assert.deepEqual(chunk([1, 2], { maxItems: 0 }), [[1], [2]]);
    });
});
