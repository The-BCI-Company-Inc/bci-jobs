import { absoluteUrl, roleAddress } from "../src/core/address.ts";
import { asFields, textField, textOrNullField } from "../src/core/door.ts";
import { INDEXNOW_KEY, SITE_ORIGIN } from "../src/core/site.ts";
import { rowList, type Database } from "./database.ts";
import { type Poster } from "./deploy-hook.ts";
import { listEvents, recordEvent } from "./events.ts";
import { INDEXNOW_ENDPOINT } from "./outside-hosts.ts";
import { readPointer } from "./pointer.ts";

export interface LiveContext {
  readonly db: Database;
  readonly assets: { fetch(request: Request): Promise<Response> };
  readonly indexNow: Poster | null;
}

export type LiveResult = "no-snapshot" | "already-live" | "not-yet" | "live";

const CHANGE_KINDS = ["role.first-seen", "role.changed", "role.closed", "role.reopened"];

async function liveKey(ctx: LiveContext): Promise<string | null> {
  const response = await ctx.assets.fetch(new Request(`${SITE_ORIGIN}/build.json`));
  if (response.status !== 200) {
    return null;
  }
  try {
    return textOrNullField(asFields(JSON.parse(await response.text()), "build.json"), "snapshotKey", "build.json");
  } catch {
    return null;
  }
}

async function changedUrls(db: Database, since: string | null): Promise<string[]> {
  const marks = CHANGE_KINDS.map(() => "?").join(", ");
  const rows = await db
    .prepare(`SELECT DISTINCT r.slug AS slug FROM events e JOIN roles r ON r.id = e.role_id WHERE e.kind IN (${marks}) AND e.at > ?`)
    .bind(...CHANGE_KINDS, since ?? "")
    .all();
  return [absoluteUrl("/"), ...rowList(rows, "changed roles").map((row, index) => absoluteUrl(roleAddress(textField(row, "slug", `changed roles[${index}]`))))];
}

export async function confirmLive(ctx: LiveContext, now: string): Promise<LiveResult> {
  const pointer = await readPointer(ctx.db);
  if (pointer.snapshotKey === null) {
    return "no-snapshot";
  }
  const lives = (await listEvents(ctx.db, 500)).filter((entry) => entry.kind === "snapshot.live");
  const last = lives[0];
  if (last?.detail["key"] === pointer.snapshotKey) {
    return "already-live";
  }
  if ((await liveKey(ctx)) !== pointer.snapshotKey) {
    return "not-yet";
  }
  const seconds = Math.round((Date.parse(now) - Date.parse(pointer.movedAt)) / 1000);
  await recordEvent(ctx.db, { at: now, kind: "snapshot.live", roleId: null, detail: { key: pointer.snapshotKey, seconds } });
  if (ctx.indexNow !== null) {
    const urls = await changedUrls(ctx.db, last?.at ?? null);
    const body = JSON.stringify({ host: new URL(SITE_ORIGIN).host, key: INDEXNOW_KEY, keyLocation: `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`, urlList: urls.slice(0, 10000) });
    try {
      const answer = await ctx.indexNow(INDEXNOW_ENDPOINT, body);
      await recordEvent(ctx.db, { at: now, kind: "indexnow.pinged", roleId: null, detail: { urls: urls.length, status: answer.status } });
    } catch (error) {
      await recordEvent(ctx.db, { at: now, kind: "indexnow.failed", roleId: null, detail: { reason: error instanceof Error ? error.message.slice(0, 200) : "unknown" } });
    }
  }
  return "live";
}
