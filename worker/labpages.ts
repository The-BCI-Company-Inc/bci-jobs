import labPagesFile from "../data/lab-pages.json" with { type: "json" };
import { integerField, rowList, type Database } from "./database.ts";
import { asFields, textField, textOrNullField } from "../src/core/door.ts";
import { parseLabPages, type LabPage } from "../src/core/lab-pages.ts";
import { leadWords, pageTitle, plainOfPage } from "../src/core/leads.ts";
import { type Lab } from "../src/core/registry.ts";
import { postingIn } from "./adapters/jsonld.ts";
import { type PoliteClient } from "./conduct.ts";
import { type NewEvent } from "./events.ts";
import { LAB_PAGE_LIST, MAX_ATTEMPTS, closeRole, resolveLeads } from "./leads.ts";
import { sha256Hex } from "./shadow.ts";
import { recordEvents } from "./store.ts";

export const LAB_PAGES: readonly LabPage[] = parseLabPages(labPagesFile);
export const PAGES_PER_RUN = 20;
export const WEEKLY_INTERVAL_MILLISECONDS = 167 * 60 * 60 * 1000;
export const RETRY_FAILED_MILLISECONDS = 27 * 24 * 60 * 60 * 1000;

export interface LabPagesContext {
  readonly db: Database;
  readonly client: PoliteClient;
  readonly labs: readonly Lab[];
  readonly now: string;
  readonly pages?: readonly LabPage[];
}

export interface LabPagesReport {
  readonly read: number;
  readonly changed: number;
  readonly leads: number;
  readonly listed: number;
}

export async function addLabPage(db: Database, page: LabPage, source: string, now: string): Promise<void> {
  await db
    .prepare("INSERT OR IGNORE INTO lab_pages (url, lab, institution, source, status, attempts, added_at) VALUES (?, ?, ?, ?, 'new', 0, ?)")
    .bind(page.url, page.lab, page.institution, source, now)
    .run();
}

async function syncSeed(db: Database, pages: readonly LabPage[], now: string): Promise<void> {
  const wanted = new Set(pages.map((page) => page.url));
  for (const page of pages) {
    await addLabPage(db, page, "seed", now);
    await db.prepare("UPDATE lab_pages SET lab = ?, institution = ? WHERE url = ? AND source = 'seed'").bind(page.lab, page.institution, page.url).run();
  }
  const held = rowList(await db.prepare("SELECT url FROM lab_pages WHERE source = 'seed'").all(), "seed pages");
  for (const row of held) {
    const url = textField(row, "url", "seed page");
    if (!wanted.has(url)) {
      await db.prepare("DELETE FROM lab_pages WHERE url = ?").bind(url).run();
    }
  }
}

interface DuePage {
  readonly url: string;
  readonly hash: string | null;
  readonly attempts: number;
}

async function duePages(db: Database, now: string, limit: number): Promise<readonly DuePage[]> {
  const weekly = new Date(Date.parse(now) - WEEKLY_INTERVAL_MILLISECONDS).toISOString();
  const monthly = new Date(Date.parse(now) - RETRY_FAILED_MILLISECONDS).toISOString();
  const rows = rowList(
    await db
      .prepare("SELECT url, text_hash, attempts FROM lab_pages WHERE status != 'gone' AND (checked_at IS NULL OR checked_at <= CASE WHEN status = 'failed' THEN ? ELSE ? END) ORDER BY checked_at LIMIT ?")
      .bind(monthly, weekly, limit)
      .all(),
    "due lab pages",
  );
  return rows.map((row, index) => ({ url: textField(row, "url", `due[${index}]`), hash: textOrNullField(row, "text_hash", `due[${index}]`), attempts: integerField(row, "attempts", `due[${index}]`) }));
}

async function addressOf(url: string): Promise<string> {
  return (await sha256Hex(url)).slice(0, 16);
}

async function openLead(db: Database, url: string, title: string, now: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO leads (id, list, title, posted_on, message_url, link, state, reason, attempts, first_seen_at, updated_at) VALUES (?, ?, ?, NULL, ?, ?, 'link', NULL, 0, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET state = 'link', reason = NULL, attempts = 0, title = excluded.title, updated_at = excluded.updated_at",
    )
    .bind(`${LAB_PAGE_LIST}:${await addressOf(url)}`, LAB_PAGE_LIST, title.slice(0, 300), url, url, now, now)
    .run();
}

async function endPageRole(ctx: LabPagesContext, url: string): Promise<void> {
  const found = await ctx.db.prepare("SELECT id, role_id FROM leads WHERE link = ? AND list = ?").bind(url, LAB_PAGE_LIST).first();
  if (found === null) {
    return;
  }
  const lead = asFields(found, "lead");
  await ctx.db.prepare("UPDATE leads SET state = 'rejected', reason = 'the page is gone', updated_at = ? WHERE id = ?").bind(ctx.now, textField(lead, "id", "lead")).run();
  const roleId = textOrNullField(lead, "role_id", "lead");
  if (roleId !== null) {
    await closeRole(ctx.db, roleId, ctx.now);
  }
}

async function checkPage(ctx: LabPagesContext, page: DuePage, events: NewEvent[]): Promise<{ changed: boolean; lead: boolean }> {
  const answer = await ctx.client.get(page.url);
  if (answer.kind !== "ok") {
    const attempts = page.attempts + 1;
    const status = answer.kind === "missing" ? (attempts >= MAX_ATTEMPTS ? "gone" : "missing") : attempts >= MAX_ATTEMPTS ? "failed" : answer.kind;
    await ctx.db.prepare("UPDATE lab_pages SET status = ?, attempts = ?, checked_at = ? WHERE url = ?").bind(status, attempts, ctx.now, page.url).run();
    if (status === "gone") {
      await endPageRole(ctx, page.url);
    }
    if (status === "gone" || status === "failed") {
      events.push({ at: ctx.now, kind: "labpage.unreadable", roleId: null, detail: { url: page.url, status } });
    }
    return { changed: false, lead: false };
  }
  const posting = postingIn(answer.body);
  const text = `${plainOfPage(answer.body)} ${posting?.descriptionHtml === null || posting?.descriptionHtml === undefined ? "" : plainOfPage(posting.descriptionHtml)}`.trim();
  const hash = await sha256Hex(text);
  const changed = page.hash !== hash;
  await ctx.db
    .prepare("UPDATE lab_pages SET status = 'read', attempts = 0, text_hash = ?, checked_at = ?, changed_at = CASE WHEN ? = 1 THEN ? ELSE changed_at END WHERE url = ?")
    .bind(hash, ctx.now, changed ? 1 : 0, ctx.now, page.url)
    .run();
  if (!changed) {
    return { changed: false, lead: false };
  }
  const named = leadWords(`${pageTitle(answer.body) ?? ""} ${text}`) > 0;
  events.push({ at: ctx.now, kind: "labpage.changed", roleId: null, detail: { url: page.url, first: page.hash === null, lead: named } });
  if (named) {
    await openLead(ctx.db, page.url, pageTitle(answer.body) ?? page.url, ctx.now);
  }
  return { changed: true, lead: named };
}

export async function runLabPages(ctx: LabPagesContext): Promise<LabPagesReport> {
  const events: NewEvent[] = [];
  await syncSeed(ctx.db, ctx.pages ?? LAB_PAGES, ctx.now);
  let changed = 0;
  let leads = 0;
  const due = await duePages(ctx.db, ctx.now, PAGES_PER_RUN);
  for (const page of due) {
    const result = await checkPage(ctx, page, events);
    changed += result.changed ? 1 : 0;
    leads += result.lead ? 1 : 0;
  }
  const resolved = await resolveLeads({ db: ctx.db, client: ctx.client, labs: ctx.labs, now: ctx.now }, events);
  await recordEvents(ctx.db, events);
  return { read: due.length, changed, leads, listed: resolved.listed };
}
