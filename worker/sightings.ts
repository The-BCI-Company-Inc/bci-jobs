import { type Hidden } from "../src/core/merge.ts";
import { type Role } from "../src/core/role.ts";
import { textField } from "../src/core/door.ts";
import { rowList, type Database } from "./database.ts";
import { eventStatement } from "./events.ts";
import { runInBatches } from "./store.ts";

const RANK_BY_VENDOR: Readonly<Record<string, number>> = { jobbank: 2, jsonld: 1 };

export function sourceRank(role: Role): number {
  return RANK_BY_VENDOR[role.id.split(":")[1] ?? ""] ?? 0;
}

export async function recordSightings(db: Database, hidden: readonly Hidden[], now: string): Promise<void> {
  if (hidden.length === 0) {
    return;
  }
  const rows = await db.prepare("SELECT hidden_id, role_id FROM sightings").all();
  const known = new Map(rowList(rows, "sightings").map((row, index) => [textField(row, "hidden_id", `sightings[${index}]`), textField(row, "role_id", `sightings[${index}]`)]));
  const fresh = hidden.filter((entry) => known.get(entry.hidden.id) !== entry.into);
  await runInBatches(
    db,
    fresh.flatMap((entry) => [
      db
        .prepare(
          "INSERT INTO sightings (hidden_id, role_id, organisation_id, apply_url, listed_on, reason, first_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(hidden_id) DO UPDATE SET role_id = excluded.role_id, reason = excluded.reason",
        )
        .bind(entry.hidden.id, entry.into, entry.hidden.id.split(":")[0] ?? "", entry.hidden.applyUrl, entry.hidden.listedOn, entry.reason, now),
      ...(known.has(entry.hidden.id) ? [] : [eventStatement(db, { at: now, kind: "role.seen-again", roleId: entry.into, detail: { sighting: entry.hidden.id, reason: entry.reason, listedOn: entry.hidden.listedOn } })]),
    ]),
  );
}
