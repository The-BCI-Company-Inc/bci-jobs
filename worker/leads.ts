import leadListsFile from "../data/lead-lists.json" with { type: "json" };
import domainsFile from "../data/university-domains.json" with { type: "json" };
import { asFields, textField, textOrNullField } from "../src/core/door.ts";
import { admission } from "../src/core/academic.ts";
import { positionOf } from "../src/core/academic.ts";
import { daysBetween } from "../src/core/dates.ts";
import { extractFields, type ExtractedField } from "../src/core/extract.ts";
import { toBlocks } from "../src/core/html-door.ts";
import { institutionOf, parseDomains, plainOf } from "../src/core/lab-post.ts";
import {
  chooseLink,
  leadWords,
  linksOf,
  offersPosition,
  pageTitle,
  parseHyperkittyMonth,
  parseLeadLists,
  parsePipermailIndex,
  parsePipermailMessage,
  plainOfPage,
  statesAnOpening,
  type LeadList,
  type ListItem,
} from "../src/core/leads.ts";
import { type Lab } from "../src/core/registry.ts";
import { NOT_STATED, type Position, type Role } from "../src/core/role.ts";
import { tagTitle } from "../src/core/tags.ts";
import { postingIn } from "./adapters/jsonld.ts";
import { type PoliteClient } from "./conduct.ts";
import { integerField, rowList, type Database } from "./database.ts";
import { type NewEvent } from "./events.ts";
import { freeSlug } from "./lab-door.ts";
import { MAX_DAYS_LISTED, endedOn } from "./lifecycle.ts";
import { DAILY_INTERVAL_MILLISECONDS, readSources, writeSource } from "./sources.ts";
import { applyPlan, readOrganisationRoles, recordEvents } from "./store.ts";

export const LEADS_ORGANISATION = "leads";
export const LAB_PAGE_LIST = "labpages";
export const SEARCH_LIST = "search";
const READ_FOR_AN_OPENING: ReadonlySet<string> = new Set([LAB_PAGE_LIST, SEARCH_LIST]);
export const MAX_MESSAGES_PER_RUN = 15;
export const MAX_PAGES_PER_RUN = 10;
export const NEWEST_MESSAGES = 150;
export const MAX_ATTEMPTS = 3;
export const LEAD_LISTS: readonly LeadList[] = parseLeadLists(leadListsFile);
const DOMAINS = parseDomains(domainsFile);

export interface LeadsContext {
  readonly db: Database;
  readonly client: PoliteClient;
  readonly labs: readonly Lab[];
  readonly now: string;
  readonly lists?: readonly LeadList[];
}

export interface LeadsReport {
  readonly read: number;
  readonly created: number;
  readonly listed: number;
  readonly rejected: number;
}

function monthUrls(list: LeadList, now: string): string[] {
  const fill = (year: string, month: number): string => list.url.replace("{year}", year).replace("{month}", String(month));
  const year = now.slice(0, 4);
  const month = Number(now.slice(5, 7));
  if (list.kind === "pipermail") {
    return [fill(year, month)];
  }
  const early = Number(now.slice(8, 10)) <= 5;
  const before = month === 1 ? [String(Number(year) - 1), 12] : [year, month - 1];
  return early ? [fill(year, month), fill(String(before[0]), Number(before[1]))] : [fill(year, month)];
}

function originOf(address: string): string {
  return /^(https:\/\/[^/]+)/.exec(address)?.[1] ?? "";
}

function hostsOf(list: LeadList): readonly string[] {
  return [originOf(list.origin).replace(/^https:\/\//, "")];
}

async function knownLeads(db: Database, list: string): Promise<ReadonlySet<string>> {
  const rows = rowList(await db.prepare("SELECT id FROM leads WHERE list = ?").bind(list).all(), "leads");
  return new Set(rows.map((row, index) => textField(row, "id", `leads[${index}]`)));
}

interface NewLead {
  readonly id: string;
  readonly title: string;
  readonly postedOn: string | null;
  readonly messageUrl: string;
  readonly link: string | null;
  readonly state: string;
  readonly reason: string | null;
}

function leadFrom(list: LeadList, item: ListItem, body: string, now: string): NewLead {
  const base = { id: `${list.id}:${item.key}`, title: item.title.slice(0, 300), postedOn: item.day !== null && item.day <= now.slice(0, 10) ? item.day : null, messageUrl: item.address };
  if (!offersPosition(item.title, body)) {
    return { ...base, link: null, state: "skipped", reason: "not a position" };
  }
  if (leadWords(`${item.title} ${body}`) === 0) {
    return { ...base, link: null, state: "skipped", reason: "no brain interface words" };
  }
  const verdict = chooseLink(DOMAINS, linksOf(body), hostsOf(list));
  if (verdict.kind === "allowed") {
    return { ...base, link: verdict.link, state: "link", reason: null };
  }
  return verdict.kind === "none" ? { ...base, link: null, state: "no-link", reason: "the post has no link" } : { ...base, link: null, state: "link-refused", reason: verdict.host };
}

async function insertLead(db: Database, list: string, lead: NewLead, now: string): Promise<void> {
  await db
    .prepare("INSERT OR IGNORE INTO leads (id, list, title, posted_on, message_url, link, state, reason, attempts, first_seen_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)")
    .bind(lead.id, list, lead.title, lead.postedOn, lead.messageUrl, lead.link, lead.state, lead.reason, now, now)
    .run();
}

function addressOf(list: LeadList, item: ListItem, now: string): string {
  return list.kind === "hyperkitty" ? `${list.indexBase}${item.address}` : `${list.indexBase.replace("{year}", now.slice(0, 4))}${item.address}`;
}

async function readList(ctx: LeadsContext, list: LeadList, events: NewEvent[]): Promise<{ created: number; ok: boolean }> {
  const known = await knownLeads(ctx.db, list.id);
  const items: ListItem[] = [];
  let failed: string | null = null;
  let readable = 0;
  for (const url of monthUrls(list, ctx.now)) {
    const answer = await ctx.client.get(url);
    if (answer.kind !== "ok") {
      failed = answer.kind === "error" ? answer.message : answer.kind === "stopped" ? `the host answered ${answer.status}` : answer.kind;
      continue;
    }
    readable += 1;
    items.push(...(list.kind === "hyperkitty" ? parseHyperkittyMonth(answer.body) : parsePipermailIndex(answer.body)));
  }
  if (failed !== null) {
    events.push({ at: ctx.now, kind: "leads.failed", roleId: null, detail: { list: list.id, reason: failed.slice(0, 200) } });
  }
  let created = 0;
  let messages = 0;
  const newest = list.kind === "pipermail" ? items.slice(-NEWEST_MESSAGES).reverse() : items;
  for (const item of newest) {
    if (known.has(`${list.id}:${item.key}`) || item.key === "") {
      continue;
    }
    const complete: ListItem = { ...item, address: addressOf(list, item, ctx.now) };
    let body = item.body ?? "";
    let day = item.day;
    if (list.kind === "pipermail") {
      if (!offersPosition(item.title, "")) {
        await insertLead(ctx.db, list.id, { id: `${list.id}:${item.key}`, title: item.title.slice(0, 300), postedOn: null, messageUrl: complete.address, link: null, state: "skipped", reason: "not a position" }, ctx.now);
        continue;
      }
      if (messages >= MAX_MESSAGES_PER_RUN) {
        continue;
      }
      messages += 1;
      const answer = await ctx.client.get(complete.address);
      if (answer.kind !== "ok") {
        continue;
      }
      const message = parsePipermailMessage(answer.body);
      body = message.body;
      day = message.day;
    }
    const lead = leadFrom(list, { ...complete, day }, body, ctx.now);
    await insertLead(ctx.db, list.id, lead, ctx.now);
    created += 1;
    events.push({ at: ctx.now, kind: "lead.created", roleId: null, detail: { lead: lead.id, state: lead.state } });
  }
  return { created, ok: readable > 0 };
}

export interface PendingLead {
  readonly id: string;
  readonly title: string;
  readonly postedOn: string | null;
  readonly link: string;
  readonly attempts: number;
  readonly list: string;
  readonly roleId: string | null;
  readonly lab: string | null;
  readonly institution: string | null;
}

async function pendingLeads(db: Database, limit: number, now: string): Promise<readonly PendingLead[]> {
  const retryCutoff = new Date(Date.parse(now) - DAILY_INTERVAL_MILLISECONDS).toISOString();
  const rows = rowList(
    await db
      .prepare(
        "SELECT leads.id AS id, leads.title AS title, leads.posted_on AS posted_on, leads.link AS link, leads.attempts AS attempts, leads.role_id AS role_id, leads.list AS list, lab_pages.lab AS lab, lab_pages.institution AS institution " +
          "FROM leads LEFT JOIN lab_pages ON lab_pages.url = leads.link WHERE leads.state = 'link' AND (leads.attempts = 0 OR leads.updated_at <= ?) ORDER BY leads.posted_on DESC, leads.first_seen_at LIMIT ?",
      )
      .bind(retryCutoff, limit)
      .all(),
    "pending leads",
  );
  return rows.map((row, index) => ({
    id: textField(row, "id", `pending[${index}]`),
    title: textField(row, "title", `pending[${index}]`),
    postedOn: textOrNullField(row, "posted_on", `pending[${index}]`),
    link: textField(row, "link", `pending[${index}]`),
    attempts: integerField(row, "attempts", `pending[${index}]`),
    list: textField(row, "list", `pending[${index}]`),
    roleId: textOrNullField(row, "role_id", `pending[${index}]`),
    lab: textOrNullField(row, "lab", `pending[${index}]`),
    institution: textOrNullField(row, "institution", `pending[${index}]`),
  }));
}

async function setState(db: Database, id: string, state: string, reason: string | null, attempts: number, roleId: string | null, now: string): Promise<void> {
  await db.prepare("UPDATE leads SET state = ?, reason = ?, attempts = ?, role_id = ?, updated_at = ? WHERE id = ?").bind(state, reason, attempts, roleId, now, id).run();
}

export interface PageRead {
  readonly title: string;
  readonly lab: string | null;
  readonly employer: string;
  readonly place: string | null;
  readonly deadline: string | null;
  readonly postedOn: string | null;
  readonly text: string;
  readonly descriptionHtml: string | null;
  readonly kind: Position | null;
  readonly opens: boolean;
  readonly missing: readonly StatedField[];
}

type StatedField = Exclude<ExtractedField, "email">;

const STATED_FIELDS: readonly StatedField[] = ["kind", "deadline", "place"];

export interface KnownPage {
  readonly lab: string | null;
  readonly institution: string | null;
}

export function readPage(body: string, link: string, known: KnownPage | null = null, postedOn: string | null = null): PageRead | null {
  const posting = postingIn(body);
  const host = /^https:\/\/([^\s/@?#:]+)/i.exec(link)?.[1]?.toLowerCase() ?? "";
  const employer = posting?.employer ?? known?.institution ?? institutionOf(DOMAINS, host)?.name ?? null;
  if (employer === null) {
    return null;
  }
  const text = posting?.descriptionHtml === null || posting?.descriptionHtml === undefined ? plainOfPage(body) : plainOfPage(posting.descriptionHtml);
  const title = posting?.title ?? (known?.lab === null || known?.lab === undefined ? (pageTitle(body) ?? "") : `Open positions: ${known.lab}`);
  const found = extractFields(title, text, posting?.postedOn ?? postedOn);
  const stated = { kind: found.kind, place: posting?.place ?? found.place, deadline: posting?.deadline ?? found.deadline };
  return {
    title,
    lab: known?.lab ?? null,
    employer,
    place: stated.place,
    deadline: stated.deadline,
    postedOn: posting?.postedOn ?? null,
    text,
    descriptionHtml: posting?.descriptionHtml ?? null,
    kind: found.kind,
    opens: posting !== null || statesAnOpening(text) || (known?.lab == null && offersPosition(pageTitle(body) ?? "", "")),
    missing: STATED_FIELDS.filter((field) => stated[field] === null),
  };
}

export function leadRole(lead: Pick<PendingLead, "id" | "title" | "postedOn" | "link">, page: PageRead, slug: string, now: string): Role {
  const title = page.title === "" ? lead.title : page.title;
  const tags = tagTitle(title);
  const day = now.slice(0, 10);
  const blocks = toBlocks(page.descriptionHtml ?? `<p>${page.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").slice(0, 12000)}</p>`);
  return {
    id: `${LEADS_ORGANISATION}:lead:${lead.id.split(":").join("-")}`,
    slug,
    title: title.slice(0, 200),
    employer: page.employer.slice(0, 200),
    lab: page.lab,
    places: page.place === null ? [] : [page.place.slice(0, 120)],
    remote: false,
    fn: tags.fn,
    level: tags.level,
    pay: null,
    modality: tags.modality,
    modalityBasis: tags.modality === NOT_STATED ? "none" : "title",
    listedOn: lead.postedOn !== null && lead.postedOn <= day ? lead.postedOn : (page.postedOn ?? day),
    confirmedOpenAt: now,
    updatedAt: now,
    closedOn: null,
    foundAt: now,
    applyUrl: lead.link,
    description: blocks,
    drawn: false,
    kind: "academic",
    position: positionOf(title) ?? positionOf(lead.title) ?? page.kind,
    deadline: page.deadline,
  };
}

async function slugOf(db: Database, roleId: string): Promise<string | null> {
  const row = await db.prepare("SELECT slug FROM roles WHERE id = ?").bind(roleId).first();
  return row === null ? null : textField(asFields(row, "role"), "slug", "role");
}

export async function closeRole(db: Database, roleId: string, now: string): Promise<void> {
  const stored = (await readOrganisationRoles(db, LEADS_ORGANISATION)).find((entry) => entry.role.id === roleId && entry.role.closedOn === null);
  if (stored !== undefined) {
    const today = now.slice(0, 10);
    await applyPlan(db, LEADS_ORGANISATION, { outcome: "applied", writes: [{ ...stored, role: { ...stored.role, closedOn: today, updatedAt: now } }], events: [{ at: now, kind: "lead.ended", roleId, detail: { why: "the page no longer passes" } }] });
  }
}

export async function resolveLeads(ctx: LeadsContext, events: NewEvent[]): Promise<{ listed: number; rejected: number }> {
  let listed = 0;
  let rejected = 0;
  for (const lead of await pendingLeads(ctx.db, MAX_PAGES_PER_RUN, ctx.now)) {
    if (lead.postedOn !== null && daysBetween(lead.postedOn, ctx.now.slice(0, 10)) > MAX_DAYS_LISTED) {
      await setState(ctx.db, lead.id, "rejected", "older than ninety days", lead.attempts, lead.roleId, ctx.now);
      rejected += 1;
      continue;
    }
    const answer = await ctx.client.get(lead.link);
    if (answer.kind === "missing") {
      await setState(ctx.db, lead.id, "rejected", "the page is gone", lead.attempts, lead.roleId, ctx.now);
      if (lead.roleId !== null) {
        await closeRole(ctx.db, lead.roleId, ctx.now);
      }
      rejected += 1;
      continue;
    }
    if (answer.kind !== "ok") {
      const attempts = lead.attempts + 1;
      await setState(ctx.db, lead.id, attempts >= MAX_ATTEMPTS ? "failed" : "link", `the page could not be read (${answer.kind})`, attempts, lead.roleId, ctx.now);
      continue;
    }
    const page = readPage(answer.body, lead.link, lead.lab === null && lead.institution === null ? null : { lab: lead.lab, institution: lead.institution }, lead.postedOn);
    const states = page === null || !READ_FOR_AN_OPENING.has(lead.list) || page.opens;
    const verdict = page === null || !states ? "none" : admission(ctx.labs, { institution: page.employer, title: page.title === "" ? lead.title : page.title, lab: null, text: page.text });
    if (page === null || verdict === "none") {
      await setState(ctx.db, lead.id, "rejected", page === null ? "the page names no institution" : states ? "does not pass the admission rule" : "the page states no opening", lead.attempts, lead.roleId, ctx.now);
      if (lead.roleId !== null) {
        await closeRole(ctx.db, lead.roleId, ctx.now);
      }
      events.push({ at: ctx.now, kind: "lead.rejected", roleId: null, detail: { lead: lead.id } });
      rejected += 1;
      continue;
    }
    const heading = page.title === "" ? lead.title : page.title;
    const slug = (lead.roleId === null ? null : await slugOf(ctx.db, lead.roleId)) ?? (await freeSlug(ctx.db, page.employer, heading, lead.id.split(":").join("-")));
    const role = leadRole(lead, page, slug, ctx.now);
    await applyPlan(ctx.db, LEADS_ORGANISATION, { outcome: "applied", writes: [{ role, misses: 0, missingSince: null, changeStamp: null }], events: [{ at: ctx.now, kind: "lead.listed", roleId: role.id, detail: { lead: lead.id, admitted: verdict, text: plainOf(role.description).length, missing: page.missing.join(",") } }] });
    await setState(ctx.db, lead.id, "listed", null, lead.attempts, role.id, ctx.now);
    listed += 1;
  }
  return { listed, rejected };
}

export async function endLeadRoles(db: Database, now: string): Promise<number> {
  const today = now.slice(0, 10);
  const writes = (await readOrganisationRoles(db, LEADS_ORGANISATION)).filter((stored) => stored.role.closedOn === null && endedOn(stored.role, today)).map((stored) => ({ ...stored, role: { ...stored.role, closedOn: today, updatedAt: now } }));
  if (writes.length > 0) {
    await applyPlan(db, LEADS_ORGANISATION, { outcome: "applied", writes, events: writes.map((stored) => ({ at: now, kind: "lead.ended", roleId: stored.role.id, detail: {} })) });
  }
  return writes.length;
}

export async function runLeads(ctx: LeadsContext): Promise<LeadsReport> {
  const sources = await readSources(ctx.db);
  const events: NewEvent[] = [];
  let read = 0;
  let created = 0;
  for (const list of ctx.lists ?? LEAD_LISTS) {
    const id = `leads-${list.id}`;
    const before = sources.get(id);
    if (before?.checkedAt !== null && before?.checkedAt !== undefined && Date.parse(ctx.now) - Date.parse(before.checkedAt) < DAILY_INTERVAL_MILLISECONDS) {
      continue;
    }
    const result = await readList(ctx, list, events);
    created += result.created;
    read += 1;
    await writeSource(ctx.db, { organisationId: id, etag: null, checkedAt: ctx.now, lastOkAt: result.ok ? ctx.now : (before?.lastOkAt ?? null), status: result.ok ? "applied" : "failed", openCount: 0 });
  }
  const resolved = read === 0 ? { listed: 0, rejected: 0 } : await resolveLeads(ctx, events);
  await recordEvents(ctx.db, events);
  return { read, created, listed: resolved.listed, rejected: resolved.rejected };
}
