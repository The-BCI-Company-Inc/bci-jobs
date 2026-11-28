import searchFile from "../data/search-queries.json" with { type: "json" };
import { parseHits, parseSearchConfig, worthReading, type SearchConfig } from "../src/core/search.ts";
import { type Lab } from "../src/core/registry.ts";
import { type PoliteClient } from "./conduct.ts";
import { type Database } from "./database.ts";
import { type NewEvent } from "./events.ts";
import { SEARCH_LIST, resolveLeads } from "./leads.ts";
import { readSources, writeSource } from "./sources.ts";
import { recordEvents } from "./store.ts";
import { sha256Hex } from "./shadow.ts";

export const SEARCH: SearchConfig = parseSearchConfig(searchFile);
export const QUERIES_PER_RUN = 3;
export const SEARCH_INTERVAL_MILLISECONDS = 167 * 60 * 60 * 1000;
export const NOT_CONFIGURED_INTERVAL_MILLISECONDS = 23 * 60 * 60 * 1000;
export const SEARCHES_PER_MONTH = 2000;

export interface SearchContext {
  readonly db: Database;
  readonly client: PoliteClient;
  readonly labs: readonly Lab[];
  readonly apiKey: string | null;
  readonly now: string;
  readonly config?: SearchConfig;
}

export interface SearchReport {
  readonly asked: number;
  readonly hits: number;
  readonly created: number;
  readonly listed: number;
}

function sourceOf(index: number): string {
  return `search-${index}`;
}

function startOf(now: string, days: number): string {
  return new Date(Date.parse(now) - days * 86_400_000).toISOString();
}

async function insertHit(db: Database, url: string, title: string, day: string | null, now: string): Promise<boolean> {
  const id = `${SEARCH_LIST}:${(await sha256Hex(url)).slice(0, 16)}`;
  const result = await db
    .prepare("INSERT OR IGNORE INTO leads (id, list, title, posted_on, message_url, link, state, reason, attempts, first_seen_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'link', NULL, 0, ?, ?)")
    .bind(id, SEARCH_LIST, (title === "" ? url : title).slice(0, 300), day !== null && day <= now.slice(0, 10) ? day : null, url, url, now, now)
    .run();
  const meta: unknown = typeof result === "object" && result !== null && "meta" in result ? result.meta : null;
  return typeof meta === "object" && meta !== null && "changes" in meta && meta.changes === 1;
}

async function searchesThisMonth(db: Database, now: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind IN ('search.asked', 'search.failed') AND at >= ?").bind(`${now.slice(0, 7)}-01T00:00:00Z`).first();
  const count = typeof row === "object" && row !== null && "n" in row ? row.n : 0;
  return typeof count === "number" ? count : 0;
}

export async function runSearch(ctx: SearchContext): Promise<SearchReport> {
  const config = ctx.config ?? SEARCH;
  const sources = await readSources(ctx.db);
  const events: NewEvent[] = [];
  const nothing: SearchReport = { asked: 0, hits: 0, created: 0, listed: 0 };
  if (ctx.apiKey === null) {
    const before = sources.get("search");
    if (before?.checkedAt === null || before?.checkedAt === undefined || Date.parse(ctx.now) - Date.parse(before.checkedAt) >= NOT_CONFIGURED_INTERVAL_MILLISECONDS) {
      await writeSource(ctx.db, { organisationId: "search", etag: null, checkedAt: ctx.now, lastOkAt: before?.lastOkAt ?? null, status: "not-configured", openCount: 0 });
      await recordEvents(ctx.db, [{ at: ctx.now, kind: "search.not-configured", roleId: null, detail: {} }]);
    }
    return nothing;
  }
  const room = SEARCHES_PER_MONTH - (await searchesThisMonth(ctx.db, ctx.now));
  if (room <= 0) {
    const before = sources.get("search");
    if (before?.status !== "capped" || before.checkedAt === null || Date.parse(ctx.now) - Date.parse(before.checkedAt) >= NOT_CONFIGURED_INTERVAL_MILLISECONDS) {
      await writeSource(ctx.db, { organisationId: "search", etag: null, checkedAt: ctx.now, lastOkAt: before?.lastOkAt ?? null, status: "capped", openCount: 0 });
      await recordEvents(ctx.db, [{ at: ctx.now, kind: "search.capped", roleId: null, detail: { limit: SEARCHES_PER_MONTH } }]);
    }
    return nothing;
  }
  const allowed = Math.min(QUERIES_PER_RUN, room);
  let asked = 0;
  let hits = 0;
  let created = 0;
  for (const [index, query] of config.queries.entries()) {
    const before = sources.get(sourceOf(index));
    if (asked >= allowed || (before?.checkedAt !== null && before?.checkedAt !== undefined && Date.parse(ctx.now) - Date.parse(before.checkedAt) < SEARCH_INTERVAL_MILLISECONDS)) {
      continue;
    }
    asked += 1;
    const body = JSON.stringify({ query, type: "auto", numResults: config.numResults, startPublishedDate: startOf(ctx.now, config.lookbackDays), contents: { highlights: true } });
    const answer = await ctx.client.post(config.url, body, { Authorization: `Bearer ${ctx.apiKey}` });
    if (answer.kind !== "ok") {
      events.push({ at: ctx.now, kind: "search.failed", roleId: null, detail: { query: index, reason: answer.kind === "error" ? answer.message.slice(0, 200) : answer.kind === "stopped" || answer.kind === "missing" ? `answered ${answer.status}` : answer.kind } });
      await writeSource(ctx.db, { organisationId: sourceOf(index), etag: null, checkedAt: ctx.now, lastOkAt: before?.lastOkAt ?? null, status: "failed", openCount: 0 });
      if (answer.kind === "stopped") {
        break;
      }
      continue;
    }
    const found = parseHits(JSON.parse(answer.body)).filter((hit) => worthReading(hit, config.refused));
    let fresh = 0;
    for (const hit of found) {
      fresh += (await insertHit(ctx.db, hit.url, hit.title, hit.day, ctx.now)) ? 1 : 0;
    }
    hits += found.length;
    created += fresh;
    events.push({ at: ctx.now, kind: "search.asked", roleId: null, detail: { query: index, hits: found.length, new: fresh } });
    await writeSource(ctx.db, { organisationId: sourceOf(index), etag: null, checkedAt: ctx.now, lastOkAt: ctx.now, status: "applied", openCount: found.length });
  }
  const resolved = await resolveLeads({ db: ctx.db, client: ctx.client, labs: ctx.labs, now: ctx.now }, events);
  await recordEvents(ctx.db, events);
  return { asked, hits, created, listed: resolved.listed };
}
