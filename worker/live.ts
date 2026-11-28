import { absoluteUrl, roleAddress } from "../src/core/address.ts";
import { asFields, asList, textField, textOrNullField } from "../src/core/door.ts";
import { INDEXNOW_KEY, SITE_ORIGIN } from "../src/core/site.ts";
import { integerField, rowList, type Database } from "./database.ts";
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

interface Build {
  readonly snapshotKey: string | null;
  readonly slices: readonly string[];
}

export const SLICE_SEPARATOR = ";";

async function liveBuild(ctx: LiveContext): Promise<Build | null> {
  const response = await ctx.assets.fetch(new Request(`${SITE_ORIGIN}/build.json`));
  if (response.status !== 200) {
    return null;
  }
  try {
    const fields = asFields(JSON.parse(await response.text()), "build.json");
    const slices = fields["slices"] === undefined ? [] : asList(fields["slices"], "build.json.slices").map((entry, index) => {
      const slice = asFields(entry, `build.json.slices[${index}]`);
      return [textField(slice, "path", "slice"), integerField(slice, "count", "slice"), textField(slice, "lastmod", "slice")].join("|");
    });
    return { snapshotKey: textOrNullField(fields, "snapshotKey", "build.json"), slices };
  } catch {
    return null;
  }
}

export function changedSlicePaths(announced: readonly string[], current: readonly string[]): string[] {
  const before = new Set(announced);
  const pathOf = (stamp: string): string => stamp.split("|")[0] ?? "";
  const added = current.filter((stamp) => !before.has(stamp)).map(pathOf);
  const dropped = announced.filter((stamp) => !current.some((other) => pathOf(other) === pathOf(stamp))).map(pathOf);
  return [...new Set([...added, ...dropped])];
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
  const build = await liveBuild(ctx);
  if (build?.snapshotKey !== pointer.snapshotKey) {
    return "not-yet";
  }
  const seconds = Math.round((Date.parse(now) - Date.parse(pointer.movedAt)) / 1000);
  await recordEvent(ctx.db, { at: now, kind: "snapshot.live", roleId: null, detail: { key: pointer.snapshotKey, seconds } });
  if (ctx.indexNow !== null) {
    const announced = (await listEvents(ctx.db, 500)).find((entry) => entry.kind === "indexnow.pinged" && typeof entry.detail["slices"] === "string")?.detail["slices"];
    const previous = typeof announced === "string" && announced !== "" ? announced.split(SLICE_SEPARATOR) : [];
    const urls = [...(await changedUrls(ctx.db, last?.at ?? null)), ...changedSlicePaths(previous, build.slices).map((path) => absoluteUrl(path))];
    const body = JSON.stringify({ host: new URL(SITE_ORIGIN).host, key: INDEXNOW_KEY, keyLocation: `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`, urlList: urls.slice(0, 10000) });
    try {
      const answer = await ctx.indexNow(INDEXNOW_ENDPOINT, body);
      if (answer.status === 200 || answer.status === 202) {
        await recordEvent(ctx.db, { at: now, kind: "indexnow.pinged", roleId: null, detail: { urls: urls.length, status: answer.status, slices: build.slices.join(SLICE_SEPARATOR) } });
      } else {
        await recordEvent(ctx.db, { at: now, kind: "indexnow.failed", roleId: null, detail: { status: answer.status, reason: (await answer.text()).slice(0, 200), urls: urls.length } });
      }
    } catch (error) {
      await recordEvent(ctx.db, { at: now, kind: "indexnow.failed", roleId: null, detail: { reason: error instanceof Error ? error.message.slice(0, 200) : "unknown" } });
    }
  }
  return "live";
}
