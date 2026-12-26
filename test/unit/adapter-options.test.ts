import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BaileysAuthError } from "../../src/core/errors";
import { mongodb } from "../../src/mongodb";
import { mysql } from "../../src/mysql";
import { postgres } from "../../src/postgres";

const isInvalidOption = (error: unknown) => error instanceof BaileysAuthError && error.code === "INVALID_OPTION";

describe("adapter options", () => {
    for (const [name, factory] of [
        ["mysql", mysql],
        ["postgres", postgres],
    ] as const) {
        it(`${name} needs exactly one connection source`, () => {
            // @ts-expect-error -- no connection source
            assert.throws(() => factory({}), isInvalidOption);
            assert.throws(
                // @ts-expect-error -- two connection sources
                () => factory({ connectionString: "x://localhost", config: {} }),
                isInvalidOption,
            );
            assert.throws(() => factory({ connectionString: "" }), isInvalidOption);
        });

        it(`${name} validates the table name`, () => {
            assert.throws(
                () => factory({ connectionString: `${name}://localhost/db`, table: "bad name" }),
                isInvalidOption,
            );
        });
    }

    it("mongodb needs exactly one of uri or client", () => {
        // @ts-expect-error -- no client source
        assert.throws(() => mongodb({}), isInvalidOption);
        assert.throws(() => mongodb({ uri: "" }), isInvalidOption);
    });

    it("mongodb validates the collection name", () => {
        assert.throws(() => mongodb({ uri: "mongodb://localhost/db", collection: "bad.name" }), isInvalidOption);
    });
});
