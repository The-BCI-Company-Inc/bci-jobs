import { expandedUrl, itemsOf, looksLikeBci, type Channel } from "../src/core/shadow.ts";
import { textOrNullField } from "../src/core/door.ts";
import { integerField, rowFields, rowList, type Database } from "./database.ts";
import { recordEvent } from "./events.ts";
import { type ObjectStore } from "./object-store.ts";
import { type PoliteClient } from "./conduct.ts";

export interface ShadowContext {
  readonly db: Database;
  readonly store: ObjectStore;
  readonly channels: readonly Channel[];
  readonly makeClient: () => PoliteClient;
  readonly hash: (text: string) => Promise<string>;
}

export interface ShadowRun {
  readonly read: number;
  readonly stopped: number;
  readonly newItems: number;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const BATCH_SIZE = 50;

async function previousHash(db: Database, channel: string): Promise<string | null> {
  const row = await db.prepare("SELECT hash FROM shadow_reads WHERE channel = ? AND hash IS NOT NULL ORDER BY day DESC LIMIT 1").bind(channel).first();
  return row === null ? null : textOrNullField(rowFields(row, "shadow read"), "hash", "shadow read");
}

async function knownKeys(db: Database, channel: string): Promise<Set<string>> {
  const rows = rowList(await db.prepare("SELECT item_key FROM shadow_items WHERE channel = ?").bind(channel).all(), "shadow items");
  return new Set(rows.map((row) => String(row["item_key"])));
}

async function readChannel(ctx: ShadowContext, client: PoliteClient, channel: Channel, now: string): Promise<{ read: boolean; stopped: boolean; newItems: number }> {
  const day = now.slice(0, 10);
  const outcome = await client.get(expandedUrl(channel.url, now));
  if (outcome.kind !== "ok") {
    const stopped = outcome.kind === "stopped";
    await ctx.db
      .prepare("INSERT OR REPLACE INTO shadow_reads (day, channel, outcome, status, bytes, hash, items_total, items_kept, items_new) VALUES (?, ?, ?, ?, 0, NULL, 0, 0, 0)")
      .bind(day, channel.id, outcome.kind, outcome.kind === "stopped" || outcome.kind === "missing" ? outcome.status : 0)
      .run();
    if (stopped) {
      await recordEvent(ctx.db, { at: now, kind: "shadow.stopped", roleId: null, detail: { channel: channel.id, status: outcome.status } });
    }
    return { read: false, stopped, newItems: 0 };
  }
  const hash = await ctx.hash(outcome.body);
  if ((await previousHash(ctx.db, channel.id)) !== hash) {
    await ctx.store.put(`shadow/academic/${day}/${channel.id}.txt`, outcome.body);
  }
  const address = expandedUrl(channel.url, now);
  const items = itemsOf(channel, outcome.body).map((item) => ({ ...item, key: new URL(item.key, address).href }));
  const kept = items.filter(looksLikeBci);
  const known = await knownKeys(ctx.db, channel.id);
  const fresh = kept.filter((item) => !known.has(item.key));
  const statements = kept.map((item) =>
    ctx.db
      .prepare("INSERT INTO shadow_items (channel, item_key, title, published, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (channel, item_key) DO UPDATE SET last_seen = excluded.last_seen, title = excluded.title")
      .bind(channel.id, item.key, item.title, item.published, day, day),
  );
  for (let start = 0; start < statements.length; start += BATCH_SIZE) {
    await ctx.db.batch(statements.slice(start, start + BATCH_SIZE));
  }
  await ctx.db
    .prepare("INSERT OR REPLACE INTO shadow_reads (day, channel, outcome, status, bytes, hash, items_total, items_kept, items_new) VALUES (?, ?, 'ok', ?, ?, ?, ?, ?, ?)")
    .bind(day, channel.id, outcome.status, outcome.body.length, hash, items.length, kept.length, fresh.length)
    .run();
  return { read: true, stopped: false, newItems: fresh.length };
}

function hostOf(channel: Channel, now: string): string {
  return new URL(expandedUrl(channel.url, now)).host;
}

export async function runShadow(ctx: ShadowContext, now: string): Promise<ShadowRun> {
  const client = ctx.makeClient();
  const byHost = new Map<string, Channel[]>();
  for (const channel of ctx.channels) {
    const host = hostOf(channel, now);
    byHost.set(host, [...(byHost.get(host) ?? []), channel]);
  }
  const results = await Promise.all(
    [...byHost.values()].map(async (group) => {
      const done: { read: boolean; stopped: boolean; newItems: number }[] = [];
      for (const channel of group) {
        done.push(await readChannel(ctx, client, channel, now));
      }
      return done;
    }),
  );
  const all = results.flat();
  await recordEvent(ctx.db, { at: now, kind: "shadow.finished", roleId: null, detail: { read: all.filter((entry) => entry.read).length, stopped: all.filter((entry) => entry.stopped).length } });
  return { read: all.filter((entry) => entry.read).length, stopped: all.filter((entry) => entry.stopped).length, newItems: all.reduce((sum, entry) => sum + entry.newItems, 0) };
}

export interface ShadowSummary {
  readonly day: string | null;
  readonly read: number;
  readonly stopped: number;
  readonly items: number;
}

export async function shadowSummary(db: Database): Promise<ShadowSummary> {
  const latest = await db.prepare("SELECT MAX(day) AS day FROM shadow_reads").first();
  const day = latest === null ? null : textOrNullField(rowFields(latest, "shadow"), "day", "shadow");
  if (day === null) {
    return { day: null, read: 0, stopped: 0, items: 0 };
  }
  const counts = await db
    .prepare("SELECT COALESCE(SUM(CASE WHEN outcome = 'ok' THEN 1 ELSE 0 END), 0) AS read, COALESCE(SUM(CASE WHEN outcome = 'stopped' THEN 1 ELSE 0 END), 0) AS stopped FROM shadow_reads WHERE day = ?")
    .bind(day)
    .first();
  const items = await db.prepare("SELECT COUNT(*) AS n FROM shadow_items").first();
  const countFields = rowFields(counts, "shadow counts");
  return { day, read: integerField(countFields, "read", "shadow"), stopped: integerField(countFields, "stopped", "shadow"), items: integerField(rowFields(items, "shadow items"), "n", "shadow") };
}
