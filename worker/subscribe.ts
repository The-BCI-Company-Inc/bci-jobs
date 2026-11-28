import { absoluteUrl } from "../src/core/address.ts";
import { DoorError, asFields, textField } from "../src/core/door.ts";
import { canonicalQuery, confirmationHtml, confirmationText } from "../src/core/digest.ts";
import { escapeHtml } from "../src/core/markup.ts";
import { isEmailAddress, type MailScope } from "../src/core/mail.ts";
import { SITE_NAME } from "../src/core/site.ts";
import { type Database } from "./database.ts";
import { recordEvent } from "./events.ts";
import { type EmailSender, type Limiter, SENDER } from "./outgoing.ts";
import { randomId, signToken, verifyToken } from "./tokens.ts";

export const CONFIRM_PATH = "/confirm/";
export const UNSUBSCRIBE_PATH = "/unsubscribe/";
export const SUBSCRIBE_PATH = "/api/subscribe";
export const MAIL_TEMPLATE_PATH = "/mail/";
export const CONFIRM_VALID_MILLISECONDS = 7 * 24 * 60 * 60 * 1000;
export const MAX_BODY_BYTES = 2048;
export const MAX_EMAIL_CHARACTERS = 254;

export interface MailEnvironment {
  readonly db: Database;
  readonly sender: EmailSender;
  readonly secret: string;
  readonly byAddress: Limiter;
  readonly byEmail: Limiter;
  readonly assets: { fetch(request: Request): Promise<Response> };
  readonly now: () => number;
}

function json(status: number, body: Record<string, boolean | string>): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

async function readLimited(request: Request): Promise<string | null> {
  const text = await request.text();
  return new TextEncoder().encode(text).length > MAX_BODY_BYTES ? null : text;
}

function asScope(value: string): MailScope | null {
  return value === "all" || value === "search" ? value : null;
}

export async function handleSubscribe(request: Request, env: MailEnvironment): Promise<Response> {
  if (request.method !== "POST") {
    return json(405, { accepted: false });
  }
  const text = await readLimited(request);
  if (text === null) {
    return json(413, { accepted: false });
  }
  let email: string;
  let scope: MailScope;
  let query: string;
  try {
    const fields = asFields(JSON.parse(text), "subscribe");
    email = textField(fields, "email", "subscribe").trim().toLowerCase();
    const parsedScope = asScope(textField(fields, "scope", "subscribe"));
    if (parsedScope === null) {
      return json(400, { accepted: false });
    }
    scope = parsedScope;
    query = scope === "search" ? canonicalQuery(typeof fields["searchQuery"] === "string" ? fields["searchQuery"] : "") : "";
  } catch (error) {
    if (error instanceof DoorError || error instanceof SyntaxError) {
      return json(400, { accepted: false });
    }
    throw error;
  }
  if (!isEmailAddress(email) || email.length > MAX_EMAIL_CHARACTERS) {
    return json(400, { accepted: false });
  }
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  const [fromAddress, forEmail] = await Promise.all([env.byAddress.limit({ key: address }), env.byEmail.limit({ key: email })]);
  if (!fromAddress.success || !forEmail.success) {
    return json(429, { accepted: false });
  }
  const token = await signToken(env.secret, { k: "confirm", e: email, s: scope, q: query, x: env.now() + CONFIRM_VALID_MILLISECONDS });
  const link = absoluteUrl(`${CONFIRM_PATH}?t=${token}`);
  try {
    await env.sender.send({ to: email, from: SENDER, subject: `Confirm your weekly email from ${SITE_NAME}`, html: confirmationHtml(link), text: confirmationText(link) });
  } catch {
    await recordEvent(env.db, { at: new Date(env.now()).toISOString(), kind: "subscribe.send-failed", roleId: null, detail: {} });
    return json(502, { accepted: false });
  }
  await recordEvent(env.db, { at: new Date(env.now()).toISOString(), kind: "subscribe.requested", roleId: null, detail: { scope } });
  return json(200, { accepted: true });
}

async function page(env: MailEnvironment, status: number, heading: string, bodyHtml: string): Promise<Response> {
  const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" };
  try {
    const template = await env.assets.fetch(new Request(absoluteUrl(MAIL_TEMPLATE_PATH)));
    if (template.status === 200) {
      const html = (await template.text()).replace("__HEADING__", () => escapeHtml(heading)).replace("__BODY__", () => bodyHtml);
      return new Response(html, { status, headers });
    }
  } catch {
    return new Response(`<!doctype html><title>${escapeHtml(heading)}</title><h1>${escapeHtml(heading)}</h1>${bodyHtml}`, { status, headers });
  }
  return new Response(`<!doctype html><title>${escapeHtml(heading)}</title><h1>${escapeHtml(heading)}</h1>${bodyHtml}`, { status, headers });
}

function form(path: string, token: string, label: string): string {
  return `<form method="post" action="${path}"><input type="hidden" name="t" value="${escapeHtml(token)}"><button class="btn btn-primary" type="submit">${escapeHtml(label)}</button></form>`;
}

const HOME_LINK = '<p><a href="/">See the jobs</a></p>';
const BAD_LINK = "This link has expired or is not complete. Ask for a new email from the home page.";

async function tokenFrom(request: Request, env: MailEnvironment, kind: string): Promise<{ token: string; payload: Record<string, unknown> | null }> {
  const url = new URL(request.url);
  let token = url.searchParams.get("t") ?? "";
  if (request.method === "POST") {
    const body = new URLSearchParams(await readLimited(request) ?? "");
    token = body.get("t") ?? token;
  }
  const payload = await verifyToken(env.secret, token, env.now());
  return { token, payload: payload !== null && payload["k"] === kind ? { ...payload } : null };
}

export async function handleConfirm(request: Request, env: MailEnvironment): Promise<Response> {
  const { token, payload } = await tokenFrom(request, env, "confirm");
  const email = typeof payload?.["e"] === "string" ? payload["e"] : null;
  const scope = typeof payload?.["s"] === "string" ? asScope(payload["s"]) : null;
  const query = typeof payload?.["q"] === "string" ? payload["q"] : "";
  if (email === null || scope === null) {
    return page(env, 400, "This link does not work", `<p>${BAD_LINK}</p>${HOME_LINK}`);
  }
  if (request.method === "GET") {
    return page(env, 200, "Confirm your weekly email", `<p>Press the button to get new roles at ${escapeHtml(email)} every Monday.</p>${form(CONFIRM_PATH, token, "Confirm")}`);
  }
  if (request.method !== "POST") {
    return new Response(null, { status: 405 });
  }
  const id = randomId();
  const at = new Date(env.now()).toISOString();
  await env.db
    .prepare("INSERT INTO subscribers (id, email, scope, query, confirmed_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET scope = excluded.scope, query = excluded.query")
    .bind(id, email, scope, query, at)
    .run();
  await recordEvent(env.db, { at, kind: "subscriber.confirmed", roleId: null, detail: { scope } });
  return new Response(null, { status: 303, headers: { location: "/joined/", "cache-control": "no-store" } });
}

export async function unsubscribeToken(secret: string, subscriberId: string): Promise<string> {
  return signToken(secret, { k: "unsub", i: subscriberId });
}

export async function handleUnsubscribe(request: Request, env: MailEnvironment): Promise<Response> {
  const { token, payload } = await tokenFrom(request, env, "unsub");
  const id = typeof payload?.["i"] === "string" ? payload["i"] : null;
  if (id === null) {
    return page(env, 400, "This link does not work", `<p>${BAD_LINK}</p>${HOME_LINK}`);
  }
  if (request.method === "GET") {
    return page(env, 200, "Stop the weekly email?", `<p>Press the button and you will get no more email from ${escapeHtml(SITE_NAME)}.</p>${form(UNSUBSCRIBE_PATH, token, "Unsubscribe")}`);
  }
  if (request.method !== "POST") {
    return new Response(null, { status: 405 });
  }
  await env.db.prepare("DELETE FROM subscribers WHERE id = ?").bind(id).run();
  await recordEvent(env.db, { at: new Date(env.now()).toISOString(), kind: "subscriber.removed", roleId: null, detail: {} });
  return page(env, 200, "You are unsubscribed", `<p>No more email will come.</p>${HOME_LINK}`);
}
