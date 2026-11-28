import { isRoleAddress } from "../src/core/address.ts";
import { textOrNullField } from "../src/core/door.ts";
import { type Database, rowFields } from "./database.ts";
import { type ObjectStore } from "./object-store.ts";
import { readPointer } from "./pointer.ts";
import { CONFIRM_PATH, SUBSCRIBE_PATH, UNSUBSCRIBE_PATH, handleConfirm, handleSubscribe, handleUnsubscribe, type MailEnvironment } from "./subscribe.ts";

export interface ServeEnvironment {
  readonly assets: { fetch(request: Request): Promise<Response> };
  readonly db: Database;
  readonly store: ObjectStore;
  readonly mail: MailEnvironment | null;
}

export const SNAPSHOT_PATH = "/snapshot.json";
export const SNAPSHOT_KEY_HEADER = "x-snapshot-key";
const GONE_PAGE = "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>This role has closed</title><body><p>This role has closed.</p><p><a href=\"/\">See open roles</a></p></body></html>";

async function closedOn(db: Database, slug: string): Promise<string | null> {
  const row = await db.prepare("SELECT closed_on FROM roles WHERE slug = ?").bind(slug).first();
  return row === null ? null : textOrNullField(rowFields(row, `role ${slug}`), "closed_on", `role ${slug}`);
}

async function snapshotResponse(env: ServeEnvironment): Promise<Response> {
  const pointer = await readPointer(env.db);
  const body = pointer.snapshotKey === null ? null : await env.store.get(pointer.snapshotKey);
  if (pointer.snapshotKey === null || body === null) {
    return new Response("No snapshot has been published yet.", { status: 404, headers: { "cache-control": "no-store" } });
  }
  return new Response(body, { headers: { "content-type": "application/json", "cache-control": "no-store", [SNAPSHOT_KEY_HEADER]: pointer.snapshotKey } });
}

export async function handleRequest(request: Request, env: ServeEnvironment): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === SNAPSHOT_PATH) {
    return snapshotResponse(env);
  }
  const mailRoute = url.pathname === SUBSCRIBE_PATH ? handleSubscribe : url.pathname === CONFIRM_PATH ? handleConfirm : url.pathname === UNSUBSCRIBE_PATH ? handleUnsubscribe : null;
  if (mailRoute !== null) {
    return env.mail === null ? new Response("Email is not set up here.", { status: 503 }) : mailRoute(request, env.mail);
  }
  if (isRoleAddress(url.pathname) && (request.method === "GET" || request.method === "HEAD")) {
    const slug = url.pathname.split("/")[2] ?? "";
    if ((await closedOn(env.db, slug)) !== null) {
      const page = await env.assets.fetch(request);
      const headers = new Headers({ "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300", "x-robots-tag": "noindex" });
      return new Response(page.status === 200 && request.method === "GET" ? page.body : request.method === "GET" ? GONE_PAGE : null, { status: 410, headers });
    }
  }
  return env.assets.fetch(request);
}
