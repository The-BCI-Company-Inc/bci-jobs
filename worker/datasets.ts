import { textField } from "../src/core/door.ts";
import { documentJson } from "../src/core/organisation.ts";
import { type CatalogueEntry } from "../src/core/catalogue.ts";
import { rowList, type Database } from "./database.ts";
import { type ObjectStore } from "./object-store.ts";
import { buildDocument } from "./snapshot.ts";

export const DATASET_KEYS = { roles: "datasets/roles.json", events: "datasets/events.jsonl", labs: "datasets/labs.csv" } as const;
export const PUBLIC_EVENT_PREFIXES = ["role.", "source.", "gate.", "snapshot.", "publish.", "posting.", "award."] as const;
export const MAX_EVENT_LINES = 500000;

export interface DatasetRun {
  readonly roles: number;
  readonly events: number;
}

export async function buildDatasets(db: Database, store: ObjectStore, catalogue: readonly CatalogueEntry[], now: string): Promise<DatasetRun> {
  const document = await buildDocument(db, catalogue, now);
  await store.put(DATASET_KEYS.roles, documentJson(document));
  const marks = PUBLIC_EVENT_PREFIXES.map(() => "kind LIKE ?").join(" OR ");
  const rows = rowList(
    await db
      .prepare(`SELECT at, kind, role_id, detail FROM (SELECT id, at, kind, role_id, detail FROM events WHERE ${marks} ORDER BY id DESC LIMIT ?) ORDER BY id ASC`)
      .bind(...PUBLIC_EVENT_PREFIXES.map((prefix) => `${prefix}%`), MAX_EVENT_LINES)
      .all(),
    "events",
  );
  const lines = rows.map((row, index) => {
    const where = `events[${index}]`;
    const detail: unknown = JSON.parse(textField(row, "detail", where));
    return JSON.stringify({ at: textField(row, "at", where), kind: textField(row, "kind", where), role: row["role_id"] ?? null, detail });
  });
  await store.put(DATASET_KEYS.events, lines.length === 0 ? "" : `${lines.join("\n")}\n`);
  return { roles: document.roles.length, events: lines.length };
}
