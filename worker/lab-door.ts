import domainsFile from "../data/university-domains.json" with { type: "json" };
import { absoluteUrl, slugify } from "../src/core/address.ts";
import { admission } from "../src/core/academic.ts";
import { DoorError, asFields, asList, textField, textOrNullField } from "../src/core/door.ts";
import { escapeHtml } from "../src/core/markup.ts";
import {
  CONFIRM_VALID_MILLISECONDS,
  POSTS_PER_ADDRESS_PER_HOUR,
  POSTS_PER_DOMAIN_PER_DAY,
  REMOVE_VALID_MILLISECONDS,
  confirmationMail,
  endsOn,
  parseDomains,
  parseSubmission,
  plainOf,
  positionOfKind,
  type LabPost,
} from "../src/core/lab-post.ts";
import { parseRole } from "../src/core/parse.ts";
import { type Lab } from "../src/core/registry.ts";
import { NOT_STATED, type Block, type Role } from "../src/core/role.ts";
import { SITE_NAME } from "../src/core/site.ts";
import { tagTitle } from "../src/core/tags.ts";
import { integerField, rowList } from "./database.ts";
import { recordEvent } from "./events.ts";
import { renderPage } from "./page.ts";
import { SENDER } from "./outgoing.ts";
import { sha256Hex } from "./shadow.ts";
import { applyPlan, readOrganisationRoles, readTakenSlugs } from "./store.ts";
import { type MailEnvironment } from "./subscribe.ts";
import { randomId, signToken, verifyToken } from "./tokens.ts";

export const POST_PATH = "/api/post";
export const POST_CONFIRM_PATH = "/post/confirm/";
export const POST_REMOVE_PATH = "/post/remove/";
export const LAB_ORGANISATION = "lab-door";
export const MAX_POST_BODY_BYTES = 64 * 1024;

const DOMAINS = parseDomains(domainsFile);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export interface LabDoorEnvironment extends MailEnvironment {
  readonly labs: () => Promise<readonly Lab[]>;
}

function json(status: number, body: Record<string, boolean | string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

async function readBody(request: Request): Promise<string | null> {
  const text = await request.text();
  return new TextEncoder().encode(text).length > MAX_POST_BODY_BYTES ? null : text;
}

function refusal(error: DoorError): Response {
  const [field, ...rest] = error.message.split(": ");
  return json(400, { accepted: false, field: field ?? "", message: rest.join(": ") });
}

async function count(env: LabDoorEnvironment, column: "email_hash" | "domain", value: string, since: string): Promise<number> {
  const row = await env.db.prepare(`SELECT COUNT(*) AS n FROM lab_posts WHERE ${column} = ? AND created_at > ?`).bind(value, since).first();
  return row === null ? 0 : integerField(asFields(row, "count"), "n", "count");
}

export async function handlePost(request: Request, env: LabDoorEnvironment): Promise<Response> {
  if (request.method !== "POST") {
    return json(405, { accepted: false });
  }
  const text = await readBody(request);
  if (text === null) {
    return json(413, { accepted: false, message: "The description is too long." });
  }
  const nowMilliseconds = env.now();
  const at = new Date(nowMilliseconds).toISOString();
  let submission: ReturnType<typeof parseSubmission>;
  try {
    submission = parseSubmission(JSON.parse(text), DOMAINS, at.slice(0, 10));
  } catch (error) {
    if (error instanceof DoorError) {
      return refusal(error);
    }
    if (error instanceof SyntaxError) {
      return json(400, { accepted: false, message: "The form could not be read." });
    }
    throw error;
  }
  const hash = await sha256Hex(submission.email);
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  const [fromAddress, forEmail] = await Promise.all([env.byAddress.limit({ key: address }), env.byEmail.limit({ key: submission.email })]);
  const [byAddress, byDomain] = await Promise.all([count(env, "email_hash", hash, new Date(nowMilliseconds - HOUR).toISOString()), count(env, "domain", submission.post.domain, new Date(nowMilliseconds - DAY).toISOString())]);
  if (!fromAddress.success || !forEmail.success || byAddress >= POSTS_PER_ADDRESS_PER_HOUR || byDomain >= POSTS_PER_DOMAIN_PER_DAY) {
    await recordEvent(env.db, { at, kind: "labdoor.limited", roleId: null, detail: { domain: submission.post.domain } });
    return json(429, { accepted: false, message: "There have been too many posts from this address or university. Try again later." });
  }
  const id = randomId();
  await env.db.prepare("INSERT INTO lab_posts (id, email_hash, domain, status, created_at, record) VALUES (?, ?, ?, 'pending', ?, ?)").bind(id, hash, submission.post.domain, at, JSON.stringify(submission.post)).run();
  const [confirm, remove] = await Promise.all([
    signToken(env.secret, { k: "labconfirm", i: id, x: nowMilliseconds + CONFIRM_VALID_MILLISECONDS }),
    signToken(env.secret, { k: "labremove", i: id, x: nowMilliseconds + REMOVE_VALID_MILLISECONDS }),
  ]);
  const mail = confirmationMail(submission.post.institution, submission.post.title, absoluteUrl(`${POST_CONFIRM_PATH}?t=${confirm}`), absoluteUrl(`${POST_REMOVE_PATH}?t=${remove}`));
  try {
    await env.sender.send({ to: submission.email, from: SENDER, subject: mail.subject, html: mail.html, text: mail.text });
  } catch {
    await env.db.prepare("DELETE FROM lab_posts WHERE id = ?").bind(id).run();
    await recordEvent(env.db, { at, kind: "labdoor.send-failed", roleId: null, detail: {} });
    return json(502, { accepted: false, message: "The email could not be sent. Try again in a few minutes." });
  }
  await recordEvent(env.db, { at, kind: "labdoor.requested", roleId: null, detail: { domain: submission.post.domain } });
  return json(200, { accepted: true, institution: submission.post.institution });
}

interface StoredPost {
  readonly id: string;
  readonly status: string;
  readonly slug: string | null;
  readonly post: LabPost | null;
}

function blocksOf(value: unknown): Block[] {
  return asList(value, "post.description").map((entry, index) => {
    const fields = asFields(entry, `post.description[${index}]`);
    const kind = textField(fields, "kind", "block");
    if (kind === "list") {
      return { kind: "list", items: asList(fields["items"], "block.items").map((item) => String(item)) };
    }
    return { kind: kind === "heading" ? "heading" : "paragraph", text: textField(fields, "text", "block") };
  });
}

function postOf(text: string): LabPost {
  const fields = asFields(JSON.parse(text), "post");
  const kind = textField(fields, "kind", "post");
  if (kind !== "Postdoc" && kind !== "PhD" && kind !== "Faculty" && kind !== "Staff") {
    throw new DoorError("post.kind", "unknown");
  }
  return {
    title: textField(fields, "title", "post"),
    kind,
    lab: textOrNullField(fields, "lab", "post"),
    institution: textField(fields, "institution", "post"),
    domain: textField(fields, "domain", "post"),
    deadline: textOrNullField(fields, "deadline", "post"),
    apply: textField(fields, "apply", "post"),
    description: blocksOf(fields["description"]),
  };
}

async function readPost(env: LabDoorEnvironment, id: string): Promise<StoredPost | null> {
  const row = await env.db.prepare("SELECT id, status, slug, record FROM lab_posts WHERE id = ?").bind(id).first();
  if (row === null) {
    return null;
  }
  const fields = asFields(row, "lab post");
  const record = textOrNullField(fields, "record", "lab post");
  return { id, status: textField(fields, "status", "lab post"), slug: textOrNullField(fields, "slug", "lab post"), post: record === null ? null : postOf(record) };
}

function page(env: LabDoorEnvironment, status: number, heading: string, bodyHtml: string): Promise<Response> {
  return renderPage(env.assets, status, heading, bodyHtml);
}

const HOME_LINK = '<p><a class="btn btn-primary" href="/">See the jobs</a></p>';
const BAD_LINK = "This link has expired or is not complete.";

function form(path: string, token: string, label: string): string {
  return `<form method="post" action="${path}"><input type="hidden" name="t" value="${escapeHtml(token)}"><button class="btn btn-primary" type="submit">${escapeHtml(label)}</button></form>`;
}

async function tokenOf(request: Request, env: LabDoorEnvironment, kind: string): Promise<{ token: string; id: string | null }> {
  let token = new URL(request.url).searchParams.get("t") ?? "";
  if (request.method === "POST") {
    const body = new URLSearchParams((await readBody(request)) ?? "");
    token = body.get("t") ?? token;
  }
  const payload = await verifyToken(env.secret, token, env.now());
  const id = payload !== null && payload["k"] === kind && typeof payload["i"] === "string" ? payload["i"] : null;
  return { token, id };
}

export function labRole(id: string, post: LabPost, slug: string, now: string): Role {
  const tags = tagTitle(post.title);
  return {
    id: `${LAB_ORGANISATION}:labdoor:${id}`,
    slug,
    title: post.title,
    employer: post.institution,
    lab: post.lab,
    places: [],
    remote: false,
    fn: tags.fn,
    level: tags.level,
    pay: null,
    modality: tags.modality,
    modalityBasis: tags.modality === NOT_STATED ? "none" : "title",
    listedOn: now.slice(0, 10),
    confirmedOpenAt: now,
    updatedAt: now,
    closedOn: null,
    foundAt: now,
    applyUrl: post.apply,
    description: post.description,
    drawn: false,
    kind: "academic",
    position: positionOfKind(post.kind),
    deadline: post.deadline,
  };
}

export async function freeSlug(db: LabDoorEnvironment["db"], institution: string, title: string, id: string): Promise<string> {
  const taken = await readTakenSlugs(db);
  const base = slugify(`${institution} ${title}`).slice(0, 80).replace(/-+$/, "");
  return taken.has(base) || base === "" ? `${base === "" ? "role" : base}-${id.slice(0, 6)}` : base;
}

export async function handlePostConfirm(request: Request, env: LabDoorEnvironment): Promise<Response> {
  const { token, id } = await tokenOf(request, env, "labconfirm");
  const stored = id === null ? null : await readPost(env, id);
  if (stored?.status !== "pending" || stored.post === null || id === null) {
    return page(env, 400, "This link does not work", `<p>${BAD_LINK}</p>${HOME_LINK}`);
  }
  if (request.method === "GET") {
    return page(env, 200, "Put your role on BCI.JOBS", `<p>${escapeHtml(stored.post.title)}<br>${escapeHtml(stored.post.institution)}</p>${form(POST_CONFIRM_PATH, token, "Confirm")}`);
  }
  if (request.method !== "POST") {
    return new Response(null, { status: 405 });
  }
  const now = new Date(env.now()).toISOString();
  const post = stored.post;
  const verdict = admission(await env.labs(), { institution: post.institution, title: post.title, lab: post.lab, text: plainOf(post.description) });
  if (verdict === "none") {
    await env.db.prepare("UPDATE lab_posts SET status = 'held', confirmed_at = ? WHERE id = ? AND status = 'pending'").bind(now, id).run();
    await recordEvent(env.db, { at: now, kind: "labdoor.held", roleId: null, detail: { domain: post.domain } });
    return page(env, 200, "Received, not listed", `<p>${SITE_NAME} lists brain computer interface roles only, and this one does not say it is one. It is not on the site. The email holds a link that deletes it.</p>${HOME_LINK}`);
  }
  const slug = await freeSlug(env.db, post.institution, post.title, id);
  const role = labRole(id, post, slug, now);
  const ends = endsOn(now.slice(0, 10), post.deadline);
  const claimed = await env.db.prepare("UPDATE lab_posts SET status = 'listed', confirmed_at = ?, ends_on = ?, slug = ? WHERE id = ? AND status = 'pending'").bind(now, ends, slug, id).run();
  if (integerField(asFields(asFields(claimed, "result")["meta"], "result.meta"), "changes", "result.meta") !== 1) {
    return page(env, 400, "This link does not work", `<p>${BAD_LINK}</p>${HOME_LINK}`);
  }
  await applyPlan(env.db, LAB_ORGANISATION, { outcome: "applied", writes: [{ role, misses: 0, missingSince: null, changeStamp: null }], events: [{ at: now, kind: "labdoor.listed", roleId: role.id, detail: { domain: post.domain, admitted: verdict } }] });
  return page(env, 200, "Your role is on BCI.JOBS", `<p>It closes on ${escapeHtml(ends)}, at the latest. It shows on the list within the hour. The email holds a second link that takes it down.</p>${HOME_LINK}`);
}

export async function handlePostRemove(request: Request, env: LabDoorEnvironment): Promise<Response> {
  const { token, id } = await tokenOf(request, env, "labremove");
  const stored = id === null ? null : await readPost(env, id);
  if (id === null || stored === null) {
    return page(env, 400, "This link does not work", `<p>${BAD_LINK}</p>${HOME_LINK}`);
  }
  if (stored.status === "removed") {
    return page(env, 200, "This role is down", `<p>It is not on ${escapeHtml(SITE_NAME)}.</p>${HOME_LINK}`);
  }
  if (request.method === "GET") {
    return page(env, 200, "Take this role down?", `<p>${stored.post === null ? "" : escapeHtml(stored.post.title)}</p>${form(POST_REMOVE_PATH, token, "Take it down")}`);
  }
  if (request.method !== "POST") {
    return new Response(null, { status: 405 });
  }
  const now = new Date(env.now()).toISOString();
  await env.db.batch([
    env.db.prepare("DELETE FROM roles WHERE id = ?").bind(`${LAB_ORGANISATION}:labdoor:${id}`),
    env.db.prepare("UPDATE lab_posts SET status = 'removed', record = NULL WHERE id = ?").bind(id),
  ]);
  await recordEvent(env.db, { at: now, kind: "labdoor.removed", roleId: null, detail: {} });
  return page(env, 200, "Your role is down", `<p>It is off ${escapeHtml(SITE_NAME)} and its text is deleted.</p>${HOME_LINK}`);
}

export async function removedSlug(db: LabDoorEnvironment["db"], slug: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS one FROM lab_posts WHERE slug = ? AND status = 'removed'").bind(slug).first();
  return row !== null;
}

export async function endLabPosts(db: LabDoorEnvironment["db"], now: string): Promise<number> {
  const today = now.slice(0, 10);
  const due = rowList(await db.prepare("SELECT id FROM lab_posts WHERE status = 'listed' AND ends_on < ?").bind(today).all(), "lab posts due");
  if (due.length === 0) {
    return 0;
  }
  const ids = new Set(due.map((row, index) => `${LAB_ORGANISATION}:labdoor:${textField(row, "id", `due[${index}]`)}`));
  const writes = (await readOrganisationRoles(db, LAB_ORGANISATION)).filter((stored) => ids.has(stored.role.id) && stored.role.closedOn === null).map((stored) => ({ ...stored, role: parseRole({ ...stored.role, closedOn: today, updatedAt: now }, "lab role") }));
  await applyPlan(db, LAB_ORGANISATION, { outcome: "applied", writes, events: writes.map((stored) => ({ at: now, kind: "labdoor.ended", roleId: stored.role.id, detail: {} })) });
  await db.batch(due.map((row, index) => db.prepare("UPDATE lab_posts SET status = 'ended', record = NULL WHERE id = ?").bind(textField(row, "id", `due[${index}]`))));
  return writes.length;
}
