import type {
    Logger,
    RecordType,
    StorageAdapter,
} from "../core/types";

export interface LegacyRecord {
    identifier: string;
    value: string | null;
}

/** Read-only view of a baileysauth v1/v2 store. */
export interface LegacySource {
    readonly name: string;
    sessions(): AsyncIterable<string>;
    credentials(session: string): Promise<string | null | undefined>;
    records(session: string): AsyncIterable<LegacyRecord>;
    close(): Promise<void>;
}

export interface MigrateLegacyOptions {
    from: LegacySource;
    to: StorageAdapter;
    /** Defaults to every session found in the source. */
    sessions?: readonly string[];
    /** Reads and validates the source without touching the target. */
    dryRun?: boolean;
    logger?: Logger;
}

export type SessionMigrationStatus = "migrated" | "skipped" | "failed" | "dry-run";

export interface SessionMigrationReport {
    session: string;
    status: SessionMigrationStatus;
    counts: Partial<Record<RecordType, number>>;
    /** False when the target holds a different number of ids than were migrated. */
    verified: boolean;
    warnings: string[];
    error?: unknown;
}

export interface MigrationReport {
    sessions: SessionMigrationReport[];
}
