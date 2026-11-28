import { OUT_PREFIX, isRoleAddress } from "../src/core/address.ts";
import { isSliceAddress } from "../src/core/slices.ts";
import { textOrNullField } from "../src/core/door.ts";
import { visitOf, type Visit } from "../src/core/visit.ts";
import { type Database, rowFields } from "./database.ts";
import { type ObjectStore } from "./object-store.ts";
import { DATASET_PATHS, DATASET_LICENSE, DATASET_LICENSE_URL, licenseText } from "../src/core/surface.ts";
import { DATASET_KEYS } from "./datasets.ts";
import { handleOut } from "./outbound.ts";
import { readPointer } from "./pointer.ts";
import { STATUS_PATH, statusResponse } from "./status.ts";
import { POST_CONFIRM_PATH, POST_PATH, POST_REMOVE_PATH, handlePost, handlePostConfirm, handlePostRemove, removedSlug } from "./lab-door.ts";
import { type Lab } from "../src/core/registry.ts";
import { CONFIRM_PATH, SUBSCRIBE_PATH, UNSUBSCRIBE_PATH, handleConfirm, handleSubscribe, handleUnsubscribe, type MailEnvironment } from "./subscribe.ts";

export interface ServeEnvironment {
  readonly assets: { fetch(request: Request): Promise<Response> };
  readonly db: Database;
  readonly store: ObjectStore;
  readonly mail: MailEnvironment | null;
  readonly labs?: () => Promise<readonly Lab[]>;
  readonly record?: (visit: Visit) => void;
}

export const SNAPSHOT_PATH = "/snapshot.json";
export const WORKER_FIRST_PATHS = ["/snapshot.json", "/status", "/api/subscribe", "/api/post", "/post/confirm/", "/post/remove/", "/confirm/", "/unsubscribe/", "/", "/roles.json", "/llms.txt", "/sitemap.xml", "/robots.txt", "/data/*", "/role/*", "/out/*", "/jobs/*"] as const;
export const SNAPSHOT_KEY_HEADER = "x-snapshot-key";
const GONE_PAGE = "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>This role has closed</title><body><p>This role has closed.</p><p><a href=\"/\">See open roles</a></p></body></html>";

const JOB_MARKUP = /<script type="application\/ld\+json">[\s\S]*?<\/script>/g;

function withoutJobMarkup(html: string): string {
  return html.replace(JOB_MARKUP, "");
}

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

const DATASET_ROUTES: Readonly<Record<string, { key: string; type: string; cadence: string }>> = {
  [DATASET_PATHS.roles]: { key: DATASET_KEYS.roles, type: "application/json", cadence: "nightly" },
  [DATASET_PATHS.events]: { key: DATASET_KEYS.events, type: "application/x-ndjson", cadence: "nightly" },
  [DATASET_PATHS.labs]: { key: DATASET_KEYS.labs, type: "text/csv", cadence: "weekly" },
};

function openDataHeaders(type: string): Record<string, string> {
  return { "content-type": `${type}; charset=utf-8`, "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "x-license": DATASET_LICENSE, link: `<${DATASET_LICENSE_URL}>; rel="license"` };
}

async function datasetResponse(env: ServeEnvironment, path: string): Promise<Response | null> {
  if (path === DATASET_PATHS.license) {
    return new Response(licenseText(), { headers: openDataHeaders("text/plain") });
  }
  const route = DATASET_ROUTES[path];
  if (route === undefined) {
    return null;
  }
  const body = await env.store.get(route.key);
  return body === null ? new Response(`This file has not been built yet. It is rebuilt ${route.cadence}.`, { status: 404, headers: { "cache-control": "no-store" } }) : new Response(body, { headers: openDataHeaders(route.type) });
}

async function route(request: Request, env: ServeEnvironment): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === SNAPSHOT_PATH) {
    return snapshotResponse(env);
  }
  if (url.pathname === STATUS_PATH && (request.method === "GET" || request.method === "HEAD")) {
    return statusResponse(env.db, env.assets, new Date().toISOString());
  }
  if (url.pathname.startsWith("/data/") && (request.method === "GET" || request.method === "HEAD")) {
    const dataset = await datasetResponse(env, url.pathname);
    if (dataset !== null) {
      return dataset;
    }
  }
  if (url.pathname.startsWith(OUT_PREFIX)) {
    return (await handleOut(request, env.db, new Date().toISOString().slice(0, 10))) ?? new Response("There is no such address.", { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  if (isSliceAddress(url.pathname) && (request.method === "GET" || request.method === "HEAD")) {
    const page = await env.assets.fetch(request);
    return page.status === 404 ? new Response(null, { status: 301, headers: { location: "/", "cache-control": "public, max-age=300" } }) : page;
  }
  const mailRoute = url.pathname === SUBSCRIBE_PATH ? handleSubscribe : url.pathname === CONFIRM_PATH ? handleConfirm : url.pathname === UNSUBSCRIBE_PATH ? handleUnsubscribe : null;
  if (mailRoute !== null) {
    return env.mail === null ? new Response("Email is not set up here.", { status: 503 }) : mailRoute(request, env.mail);
  }
  const doorRoute = url.pathname === POST_PATH ? handlePost : url.pathname === POST_CONFIRM_PATH ? handlePostConfirm : url.pathname === POST_REMOVE_PATH ? handlePostRemove : null;
  if (doorRoute !== null) {
    return env.mail === null || env.labs === undefined ? new Response("Posting is not set up here.", { status: 503 }) : doorRoute(request, { ...env.mail, labs: env.labs });
  }
  if (isRoleAddress(url.pathname) && (request.method === "GET" || request.method === "HEAD")) {
    const slug = url.pathname.split("/")[2] ?? "";
    if (await removedSlug(env.db, slug)) {
      return new Response(request.method === "GET" ? GONE_PAGE : null, { status: 410, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
    }
    if ((await closedOn(env.db, slug)) !== null) {
      const page = await env.assets.fetch(request);
      const headers = new Headers({ "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300", "x-robots-tag": "noindex" });
      const body = page.status === 200 && request.method === "GET" ? withoutJobMarkup(await page.text()) : request.method === "GET" ? GONE_PAGE : null;
      return new Response(body, { status: 410, headers });
    }
  }
  return env.assets.fetch(request);
}

function countryOf(request: Request): string | null {
  const cloudflare: unknown = Reflect.get(request, "cf");
  const country: unknown = typeof cloudflare === "object" && cloudflare !== null ? Reflect.get(cloudflare, "country") : null;
  return typeof country === "string" ? country : null;
}

export async function handleRequest(request: Request, env: ServeEnvironment): Promise<Response> {
  const response = await route(request, env);
  if (env.record !== undefined) {
    const visit = visitOf(request.method, new URL(request.url).pathname, response.status, request.headers.get("user-agent"), countryOf(request));
    if (visit !== null) {
      env.record(visit);
    }
  }
  return response;
}
