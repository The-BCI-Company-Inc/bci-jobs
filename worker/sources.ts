import { type Cadence } from "../src/core/catalogue.ts";
import { instantField, textField, textOrNullField, type Fields } from "../src/core/door.ts";
import { integerField, rowList, type Database } from "./database.ts";

export const READ_INTERVAL_MILLISECONDS = 29 * 60 * 1000;
export const DAILY_INTERVAL_MILLISECONDS = 23 * 60 * 60 * 1000;

export interface SourceState {
  readonly organisationId: string;
  readonly etag: string | null;
  readonly checkedAt: string | null;
  readonly lastOkAt: string | null;
  readonly status: string;
  readonly openCount: number;
}

function instantOrNull(row: Fields, key: string, where: string): string | null {
  return row[key] === null ? null : instantField(row, key, where);
}

export async function readSources(db: Database): Promise<ReadonlyMap<string, SourceState>> {
  const rows = await db.prepare("SELECT organisation_id, etag, checked_at, last_ok_at, status, open_count FROM sources").all();
  const states = rowList(rows, "sources").map((row, index): SourceState => {
    const where = `sources[${index}]`;
    return {
      organisationId: textField(row, "organisation_id", where),
      etag: textOrNullField(row, "etag", where),
      checkedAt: instantOrNull(row, "checked_at", where),
      lastOkAt: instantOrNull(row, "last_ok_at", where),
      status: textField(row, "status", where),
      openCount: integerField(row, "open_count", where),
    };
  });
  return new Map(states.map((state) => [state.organisationId, state]));
}

export async function writeSource(db: Database, state: SourceState): Promise<void> {
  await db
    .prepare(
      "INSERT INTO sources (organisation_id, etag, checked_at, last_ok_at, status, open_count) VALUES (?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(organisation_id) DO UPDATE SET etag = excluded.etag, checked_at = excluded.checked_at, last_ok_at = excluded.last_ok_at, status = excluded.status, open_count = excluded.open_count",
    )
    .bind(state.organisationId, state.etag, state.checkedAt, state.lastOkAt, state.status, state.openCount)
    .run();
}

export function isDue(state: SourceState | undefined, now: string, cadence: Cadence): boolean {
  const interval = cadence === "daily" ? DAILY_INTERVAL_MILLISECONDS : READ_INTERVAL_MILLISECONDS;
  return state?.checkedAt === null || state === undefined || Date.parse(now) - Date.parse(state.checkedAt) >= interval;
}

export async function forgetMarkersWhenRulesChange(db: Database, signature: string): Promise<boolean> {
  const row = await db.prepare("SELECT etag FROM sources WHERE organisation_id = 'rules'").first();
  const known = typeof row === "object" && row !== null && "etag" in row && typeof row.etag === "string" ? row.etag : null;
  if (known === signature) {
    return false;
  }
  await db.batch([
    db.prepare("UPDATE sources SET etag = NULL WHERE organisation_id != 'rules'"),
    db.prepare("INSERT INTO sources (organisation_id, etag, checked_at, last_ok_at, status, open_count) VALUES ('rules', ?, NULL, NULL, 'rules', 0) ON CONFLICT(organisation_id) DO UPDATE SET etag = excluded.etag").bind(signature),
  ]);
  return true;
}
