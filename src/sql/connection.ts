import { BaileysAuthError } from "../core/errors";

export type ConnectionSource<Pool, Config> =
    | { pool: Pool; connectionString?: never; config?: never }
    | { connectionString: string; pool?: never; config?: never }
    | { config: Config; pool?: never; connectionString?: never };

export const resolveConnection = <Pool, Config>(
    adapter: string,
    source: Partial<{ pool: Pool; connectionString: string; config: Config }>,
):
    | { kind: "pool"; pool: Pool }
    | { kind: "connectionString"; value: string }
    | {
          kind: "config";
          value: Config;
      } => {
    const provided = (["pool", "connectionString", "config"] as const).filter((key) => source[key] !== undefined);
    if (provided.length !== 1) {
        throw new BaileysAuthError(
            "INVALID_OPTION",
            `The ${adapter} adapter needs exactly one of "pool", "connectionString" or "config"`,
        );
    }
    if (source.pool !== undefined) {
        return { kind: "pool", pool: source.pool };
    }
    if (source.connectionString !== undefined) {
        if (typeof source.connectionString !== "string" || source.connectionString.length === 0) {
            throw new BaileysAuthError("INVALID_OPTION", `"connectionString" must be a non-empty string`);
        }
        return { kind: "connectionString", value: source.connectionString };
    }
    return { kind: "config", value: source.config as Config };
};
