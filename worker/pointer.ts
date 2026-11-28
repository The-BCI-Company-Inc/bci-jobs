import { instantField, textOrNullField } from "../src/core/door.ts";
import { rowFields, type Database } from "./database.ts";
import { eventStatement } from "./events.ts";

export const PUBLISHED = "published";

export interface Pointer {
  readonly snapshotKey: string | null;
  readonly previousKey: string | null;
  readonly movedAt: string;
}

export class NothingToRevertError extends Error {
  constructor() {
    super("The published pointer has no previous snapshot to go back to.");
    this.name = "NothingToRevertError";
  }
}

export async function readPointer(db: Database, name: string = PUBLISHED): Promise<Pointer> {
  const row = await db.prepare("SELECT snapshot_key, previous_key, moved_at FROM pointer WHERE name = ?").bind(name).first();
  const fields = rowFields(row, `pointer ${name}`);
  return {
    snapshotKey: textOrNullField(fields, "snapshot_key", `pointer ${name}`),
    previousKey: textOrNullField(fields, "previous_key", `pointer ${name}`),
    movedAt: instantField(fields, "moved_at", `pointer ${name}`),
  };
}

async function writePointer(db: Database, next: { snapshotKey: string | null; previousKey: string | null }, at: string, kind: string): Promise<void> {
  await db.batch([
    db.prepare("UPDATE pointer SET snapshot_key = ?, previous_key = ?, moved_at = ? WHERE name = ?").bind(next.snapshotKey, next.previousKey, at, PUBLISHED),
    eventStatement(db, { at, kind, roleId: null, detail: { to: next.snapshotKey, from: next.previousKey } }),
  ]);
}

export async function movePointer(db: Database, snapshotKey: string, at: string): Promise<void> {
  const current = await readPointer(db);
  await writePointer(db, { snapshotKey, previousKey: current.snapshotKey }, at, "snapshot.moved");
}

export async function revertPointer(db: Database, at: string): Promise<void> {
  const current = await readPointer(db);
  if (current.previousKey === null) {
    throw new NothingToRevertError();
  }
  await writePointer(db, { snapshotKey: current.previousKey, previousKey: current.snapshotKey }, at, "snapshot.reverted");
}
