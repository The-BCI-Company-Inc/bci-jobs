import { asFields, textField, textOrNullField } from "../src/core/door.ts";
import { parseRole } from "../src/core/parse.ts";
import { type Role } from "../src/core/role.ts";
import { integerField, rowList, type Database, type Statement } from "./database.ts";
import { eventStatement, type NewEvent } from "./events.ts";
import { type SourcePlan, type StoredRole } from "./lifecycle.ts";

const BATCH_SIZE = 50;

function storedFrom(row: Readonly<Record<string, unknown>>, where: string): StoredRole {
  const record: unknown = JSON.parse(textField(row, "record", where));
  return {
    role: parseRole(asFields(record, `${where}.record`), `${where}.record`),
    misses: integerField(row, "misses", where),
    missingSince: textOrNullField(row, "missing_since", where),
    changeStamp: textOrNullField(row, "change_stamp", where),
  };
}

export async function readOrganisationRoles(db: Database, organisationId: string): Promise<readonly StoredRole[]> {
  const rows = await db.prepare("SELECT record, misses, missing_since, change_stamp FROM roles WHERE organisation_id = ?").bind(organisationId).all();
  return rowList(rows, "roles").map((row, index) => storedFrom(row, `roles[${index}]`));
}

export async function readAllRoles(db: Database): Promise<readonly StoredRole[]> {
  const rows = await db.prepare("SELECT record, misses, missing_since, change_stamp FROM roles").all();
  return rowList(rows, "roles").map((row, index) => storedFrom(row, `roles[${index}]`));
}

export async function readTakenSlugs(db: Database): Promise<ReadonlySet<string>> {
  const rows = await db.prepare("SELECT slug FROM roles").all();
  return new Set(rowList(rows, "slugs").map((row, index) => textField(row, "slug", `slugs[${index}]`)));
}

export function seenKey(sourceId: string, stamp: string): string {
  return `${sourceId}\u0000${stamp}`;
}

export async function readSeenPostings(db: Database, organisationId: string): Promise<ReadonlySet<string>> {
  const rows = await db.prepare("SELECT source_id, stamp FROM seen_postings WHERE organisation_id = ?").bind(organisationId).all();
  return new Set(rowList(rows, "seen postings").map((row, index) => seenKey(textField(row, "source_id", `seen[${index}]`), textField(row, "stamp", `seen[${index}]`))));
}

export async function recordSeenPostings(db: Database, organisationId: string, entries: readonly { readonly sourceId: string; readonly stamp: string }[], day: string): Promise<void> {
  await runInBatches(
    db,
    entries.map((entry) => db.prepare("INSERT OR IGNORE INTO seen_postings (organisation_id, source_id, stamp, seen_on) VALUES (?, ?, ?, ?)").bind(organisationId, entry.sourceId, entry.stamp, day)),
  );
}

function roleStatement(db: Database, organisationId: string, stored: StoredRole): Statement {
  const role: Role = stored.role;
  return db
    .prepare(
      "INSERT INTO roles (id, organisation_id, slug, listed_on, closed_on, confirmed_open_at, updated_at, record, misses, missing_since, change_stamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET closed_on = excluded.closed_on, confirmed_open_at = excluded.confirmed_open_at, updated_at = excluded.updated_at, record = excluded.record, misses = excluded.misses, missing_since = excluded.missing_since, change_stamp = excluded.change_stamp",
    )
    .bind(role.id, organisationId, role.slug, role.listedOn, role.closedOn, role.confirmedOpenAt, role.updatedAt, JSON.stringify(role), stored.misses, stored.missingSince, stored.changeStamp);
}

export async function runInBatches(db: Database, statements: readonly Statement[]): Promise<void> {
  for (let start = 0; start < statements.length; start += BATCH_SIZE) {
    await db.batch(statements.slice(start, start + BATCH_SIZE));
  }
}

export async function applyPlan(db: Database, organisationId: string, plan: SourcePlan): Promise<void> {
  await runInBatches(db, [...plan.writes.map((stored) => roleStatement(db, organisationId, stored)), ...plan.events.map((entry) => eventStatement(db, entry))]);
}

export async function recordEvents(db: Database, events: readonly NewEvent[]): Promise<void> {
  await runInBatches(db, events.map((entry) => eventStatement(db, entry)));
}
