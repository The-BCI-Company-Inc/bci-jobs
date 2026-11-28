import { instantField, textField, textOrNullField } from "../src/core/door.ts";
import { rowList, type Database } from "./database.ts";
import { readPointer } from "./pointer.ts";

export const MIN_BUILD_GAP_MILLISECONDS = 15 * 60 * 1000;
export const RETRY_AFTER_FAILURE_MILLISECONDS = 5 * 60 * 1000;
export const MAX_BUILDS_PER_DAY = 36;
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

export type BuildDecision =
  | { readonly due: true; readonly key: string }
  | { readonly due: false; readonly reason: "no-snapshot" | "already-requested" | "already-live" | "too-soon" | "daily-limit" };

export async function buildDue(db: Database, now: string): Promise<BuildDecision> {
  const pointer = await readPointer(db);
  if (pointer.snapshotKey === null) {
    return { due: false, reason: "no-snapshot" };
  }
  const key = pointer.snapshotKey;
  const since = new Date(Date.parse(now) - DAY_MILLISECONDS).toISOString();
  const rows = rowList(
    await db.prepare("SELECT at, kind, json_extract(detail, '$.key') AS key FROM events WHERE kind IN ('build.requested', 'build.request-failed', 'snapshot.live') AND at > ? ORDER BY id DESC").bind(since).all(),
    "build events",
  );
  const events = rows.map((row, index) => ({ at: instantField(row, "at", `build events[${index}]`), kind: textField(row, "kind", `build events[${index}]`), key: textOrNullField(row, "key", `build events[${index}]`) }));
  if (events.some((entry) => entry.kind === "snapshot.live" && entry.key === key)) {
    return { due: false, reason: "already-live" };
  }
  if (events.some((entry) => entry.kind === "build.requested" && entry.key === key)) {
    return { due: false, reason: "already-requested" };
  }
  if (events.filter((entry) => entry.kind === "build.requested").length >= MAX_BUILDS_PER_DAY) {
    return { due: false, reason: "daily-limit" };
  }
  const last = events.find((entry) => entry.kind !== "snapshot.live");
  if (last !== undefined) {
    const wait = last.kind === "build.requested" ? MIN_BUILD_GAP_MILLISECONDS : RETRY_AFTER_FAILURE_MILLISECONDS;
    if (Date.parse(now) - Date.parse(last.at) < wait) {
      return { due: false, reason: "too-soon" };
    }
  }
  return { due: true, key };
}
