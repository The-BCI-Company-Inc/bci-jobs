import { asFields, instantField, textField, textOrNullField } from "../src/core/door.ts";
import { integerField, rowList, type Database } from "./database.ts";

export interface NewEvent {
  readonly at: string;
  readonly kind: string;
  readonly roleId: string | null;
  readonly detail: Readonly<Record<string, string | number | boolean | null>>;
}

export interface StoredEvent extends NewEvent {
  readonly id: number;
}

const INSERT = "INSERT INTO events (at, kind, role_id, detail) VALUES (?, ?, ?, ?)";

export function eventStatement(db: Database, event: NewEvent): ReturnType<Database["prepare"]> {
  return db.prepare(INSERT).bind(event.at, event.kind, event.roleId, JSON.stringify(event.detail));
}

export async function recordEvent(db: Database, event: NewEvent): Promise<void> {
  await eventStatement(db, event).run();
}

function parseDetail(text: string, where: string): Readonly<Record<string, string | number | boolean | null>> {
  const raw: unknown = JSON.parse(text);
  const detail: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(asFields(raw, `${where}.detail`))) {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      detail[key] = value;
    } else {
      throw new Error(`${where}.${key}: detail holds only text, numbers, flags and null`);
    }
  }
  return detail;
}

export async function listEvents(db: Database, limit: number): Promise<readonly StoredEvent[]> {
  const rows = await db.prepare("SELECT id, at, kind, role_id, detail FROM events ORDER BY id DESC LIMIT ?").bind(limit).all();
  return rowList(rows, "events").map((row, index) => ({
    id: integerField(row, "id", `events[${index}]`),
    at: instantField(row, "at", `events[${index}]`),
    kind: textField(row, "kind", `events[${index}]`),
    roleId: textOrNullField(row, "role_id", `events[${index}]`),
    detail: parseDetail(textField(row, "detail", `events[${index}]`), `events[${index}]`),
  }));
}
