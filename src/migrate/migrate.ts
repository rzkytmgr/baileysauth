import { serialize } from "../core/serializer";
import {
    CREDS_ID,
    CREDS_TYPE,
    type RecordType,
    type StoredRecord,
} from "../core/types";
import { validateSession } from "../core/validate";
import {
    LEGACY_CREDS_IDENTIFIER,
    parseLegacyIdentifier,
    parseLegacyValue,
} from "./legacy-format";
import type {
    MigrateLegacyOptions,
    MigrationReport,
    SessionMigrationReport,
} from "./types";

const WRITE_BATCH_SIZE = 500;

const collect = async <T>(iterable: AsyncIterable<T>): Promise<T[]> => {
    const items: T[] = [];
    for await (const item of iterable) {
        items.push(item);
    }
    return items;
};

const convert = (raw: string) => serialize(parseLegacyValue(raw));

/**
 * Copies v1/v2 sessions into a new store. The source is only read. Neither store is closed.
 * Credentials are written last, so an interrupted session has none in the target and is
 * migrated again on the next run; sessions that already have credentials there are skipped.
 */
export const migrateLegacy = async (options: MigrateLegacyOptions): Promise<MigrationReport> => {
    const { from, to, dryRun = false, logger } = options;
    const sessions = options.sessions ?? await collect(from.sessions());

    if (!dryRun) {
        await to.init();
    }

    const reports: SessionMigrationReport[] = [];
    for (const session of sessions) {
        const report: SessionMigrationReport = { session, status: "failed", counts: {}, verified: false, warnings: [] };
        reports.push(report);

        try {
            validateSession(session);
        } catch (error) {
            report.error = error;
            continue;
        }

        try {
            const rawCreds = await from.credentials(session);
            if (rawCreds === undefined || rawCreds === null) {
                report.warnings.push("the session has no credentials in the source");
                continue;
            }
            const creds = convert(rawCreds);

            if (!dryRun && (await to.get(session, CREDS_TYPE, [CREDS_ID])).size > 0) {
                report.status = "skipped";
                report.warnings.push("the session already has credentials in the target");
                continue;
            }

            let pending: StoredRecord[] = [];
            const flush = async () => {
                if (!dryRun && pending.length > 0) {
                    await to.write(session, { upsert: pending, delete: [] });
                }
                pending = [];
            };

            for await (const { identifier, value } of from.records(session)) {
                if (identifier === LEGACY_CREDS_IDENTIFIER) {
                    continue;
                }
                const parsed = parseLegacyIdentifier(identifier);
                if (!parsed) {
                    report.warnings.push(`skipped "${identifier}": unknown key type`);
                    continue;
                }
                if (value === null) {
                    report.warnings.push(`skipped "${identifier}": empty value`);
                    continue;
                }
                let serialized: string;
                try {
                    serialized = convert(value);
                } catch {
                    report.warnings.push(`skipped "${identifier}": value is not valid JSON`);
                    continue;
                }
                pending.push({ type: parsed.type, id: parsed.id, value: serialized });
                report.counts[parsed.type] = (report.counts[parsed.type] ?? 0) + 1;
                if (pending.length >= WRITE_BATCH_SIZE) {
                    await flush();
                }
            }
            await flush();

            if (dryRun) {
                report.status = "dry-run";
                report.verified = true;
                continue;
            }

            await to.write(session, { upsert: [{ type: CREDS_TYPE, id: CREDS_ID, value: creds }], delete: [] });
            report.counts[CREDS_TYPE] = 1;
            report.status = "migrated";
            report.verified = await verify(options, session, report);
            logger?.debug({ session, counts: report.counts, verified: report.verified }, "migrated legacy session");
        } catch (error) {
            report.status = "failed";
            report.error = error;
            logger?.warn({ session, err: error }, "failed to migrate legacy session");
        }
    }

    return { sessions: reports };
};

const verify = async ({ to }: MigrateLegacyOptions, session: string, report: SessionMigrationReport) => {
    let verified = true;
    for (const [type, expected] of Object.entries(report.counts) as [RecordType, number][]) {
        const actual = type === CREDS_TYPE
            ? (await to.get(session, CREDS_TYPE, [CREDS_ID])).size
            : (await collect(to.listIds(session, type))).length;
        if (actual !== expected) {
            verified = false;
            report.warnings.push(`target holds ${actual} "${type}" records, ${expected} were migrated`);
        }
    }
    return verified;
};
