import { slugOfOutAddress } from "../src/core/address.ts";
import { asFields, textField } from "../src/core/door.ts";
import { parseRole } from "../src/core/parse.ts";
import { integerField, rowList, type Database } from "./database.ts";

export const UTM_SOURCE = "bci.jobs";

export function withSource(applyUrl: string): string {
  if (applyUrl.startsWith("mailto:")) {
    return applyUrl;
  }
  const target = new URL(applyUrl);
  target.searchParams.set("utm_source", UTM_SOURCE);
  return target.href;
}

export async function recordApply(db: Database, slug: string, day: string): Promise<void> {
  await db.prepare("INSERT INTO applies (day, slug, n) VALUES (?, ?, 1) ON CONFLICT (day, slug) DO UPDATE SET n = n + 1").bind(day, slug).run();
}

export interface ApplyTotals {
  readonly days: number;
  readonly total: number;
  readonly top: readonly (readonly [string, number])[];
}

export const TOP_APPLIED = 5;

export async function applyTotals(db: Database, today: string, days: number): Promise<ApplyTotals> {
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86400000).toISOString().slice(0, 10);
  const rows = rowList(await db.prepare("SELECT slug, SUM(n) AS n FROM applies WHERE day >= ? GROUP BY slug ORDER BY n DESC, slug ASC").bind(since).all(), "applies");
  const all = rows.map((row, index) => [textField(row, "slug", `applies[${index}]`), integerField(row, "n", `applies[${index}]`)] as const);
  return { days, total: all.reduce((sum, [, n]) => sum + n, 0), top: all.slice(0, TOP_APPLIED) };
}

const NOT_FOUND = "There is no such role.";

export async function handleOut(request: Request, db: Database, today: string): Promise<Response | null> {
  const slug = slugOfOutAddress(new URL(request.url).pathname);
  if (slug === null) {
    return null;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Only reading is allowed here.", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const row = await db.prepare("SELECT record FROM roles WHERE slug = ?").bind(slug).first();
  if (row === null) {
    return new Response(NOT_FOUND, { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  const role = parseRole(asFields(JSON.parse(textField(asFields(row, `role ${slug}`), "record", `role ${slug}`)), `role ${slug}.record`), `role ${slug}.record`);
  if (role.closedOn !== null) {
    return new Response("This role has closed.", { status: 410, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });
  }
  if (request.method === "GET") {
    await recordApply(db, slug, today);
  }
  return new Response(null, { status: 302, headers: { location: withSource(role.applyUrl), "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
}
