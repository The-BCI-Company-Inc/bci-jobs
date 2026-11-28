import { gzipSync } from "node:zlib";
import { asFields, asList, textField } from "../src/core/door.ts";
import { parseRoleDocument } from "../src/core/parse.ts";
import { isOpen } from "../src/core/role.ts";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { ROLE_PAGE_GZIP_BYTES } from "./budget.ts";
import { integerField } from "../worker/database.ts";
import { fetchLive, fetchWithoutFollowing } from "./live-fetch.ts";
import { BEACON_HOST, liveFindings, p95, type PageHeaders } from "./live-rules.ts";

const originIndex = process.argv.indexOf("--origin");
const origin = originIndex >= 0 ? (process.argv[originIndex + 1] ?? SITE_ORIGIN) : SITE_ORIGIN;

async function get(path: string): Promise<{ status: number; text: string; key: string | null }> {
  const response = await fetchLive(`${origin}${path}`);
  return { status: response.status, text: response.text, key: response.header("x-snapshot-key") };
}

const snapshot = await get("/snapshot.json");
const document = snapshot.status === 200 ? parseRoleDocument(JSON.parse(snapshot.text)) : null;
const open = document === null ? [] : document.roles.filter(isOpen);
const built = await get("/build.json");
const builtKey = built.status === 200 ? textField(asFields(JSON.parse(built.text), "build.json"), "snapshotKey", "build.json") : null;
const list = await get("/roles.json");
const listCount = list.status === 200 ? parseRoleDocumentCount(list.text) : null;
const sample = open[0];
const samplePage = sample === undefined ? null : await get(`/role/${sample.slug}/`);
const closed = document?.roles.find((role) => !isOpen(role));
const closedPage = closed === undefined ? null : await get(`/role/${closed.slug}/`);
const events = await get("/data/events.jsonl");
const seconds = events.status === 200 ? liveSeconds(events.text) : [];
const EXPECTED_FOR_A_BROWSER: readonly (readonly [string, number])[] = [["/", 200], ["/robots.txt", 200], ["/sitemap.xml", 200], ["/llms.txt", 200], ["/status", 200], ["/confirm/?t=check", 400], ["/unsubscribe/?t=check", 400], ["/data/LICENSE.txt", 200], ["/data/roles.json", 200], ["/data/events.jsonl", 200]];
const builtSlices = built.status === 200 ? asList(asFields(JSON.parse(built.text), "build.json")["slices"] ?? [], "build.json.slices").map((entry, index) => textField(asFields(entry, `slices[${index}]`), "path", "slice")) : [];
const answers = await Promise.all([...EXPECTED_FOR_A_BROWSER, ...builtSlices.map((path): readonly [string, number] => [path, 200])].map(async ([path, expected]) => ({ path, expected, status: (await fetchLive(`${origin}${path}`, true)).status })));
const sitemap = await get("/sitemap.xml");
async function pageHeaders(path: string): Promise<PageHeaders> {
  const page = await fetchLive(`${origin}${path}`, true);
  return { path, cacheControl: page.header("cache-control"), contentSecurityPolicy: page.header("content-security-policy"), hasBeacon: page.text.includes(BEACON_HOST) };
}
const pages = await Promise.all(["/", ...(sample === undefined ? [] : [`/role/${sample.slug}/`])].map(pageHeaders));
const outAnswer = sample === undefined ? null : await fetchWithoutFollowing(`${origin}/out/${sample.slug}`, "HEAD");
const wwwAnswer = origin === SITE_ORIGIN ? await fetchWithoutFollowing(`${new URL(origin).protocol}//www.${new URL(origin).host}/`) : null;

function parseRoleDocumentCount(text: string): number {
  return asList(JSON.parse(text), "roles.json").length;
}

function liveSeconds(text: string): number[] {
  const found: number[] = [];
  for (const line of text.split("\n").filter((entry) => entry !== "")) {
    const entry = asFields(JSON.parse(line), "event");
    if (textField(entry, "kind", "event") === "snapshot.live") {
      found.push(integerField(asFields(entry["detail"], "detail"), "seconds", "detail"));
    }
  }
  return found;
}

const findings = liveFindings({
  origin,
  snapshotStatus: snapshot.status,
  snapshotKey: snapshot.key,
  builtKey,
  openInSnapshot: open.length,
  openInList: listCount,
  samplePageGzipBytes: samplePage === null ? null : gzipSync(samplePage.text).length,
  samplePageStatus: samplePage?.status ?? null,
  closedPageStatus: closedPage?.status ?? null,
  answers,
  pages,
  outbound: outAnswer === null ? null : { status: outAnswer.status, location: outAnswer.header("location") },
  www: wwwAnswer === null ? null : { status: wwwAnswer.status, location: wwwAnswer.header("location") },
  sitemapLocations: (sitemap.text.match(/<loc>/g) ?? []).length,
  budgetBytes: ROLE_PAGE_GZIP_BYTES,
  liveSeconds: seconds,
});
for (const finding of findings) {
  console.error(finding);
}
const spread = p95(seconds);
console.log(`${origin}: ${open.length} open roles, ${seconds.length} timed publishes${spread === null ? "" : `, p95 ${Math.round(spread)} s to live`}`);
process.exit(findings.length === 0 ? 0 : 1);
