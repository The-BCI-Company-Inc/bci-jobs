import { encodeRoleList } from "../src/core/files.ts";
import { FIRST_VIEW_GZIP_BYTES, FONT_FILE_BYTES, HTML_RESPONSE_GZIP_BYTES, ROLE_COUNT_FOR_SIZE, ROLE_PAGE_GZIP_BYTES, SCRIPT_GZIP_BYTES } from "./budget.ts";
import {
  addressOfPage,
  gzipBytes,
  hostViolations,
  htmlViolations,
  imagePathOf,
  imageViolations,
  rolePageViolations,
  sitemapViolations,
  sizeViolations,
  storageViolations,
} from "./dist-rules.ts";
import { listFiles, readBytes, readText } from "./repository.ts";
import { type Violation } from "./rules.ts";
import { syntheticRoles } from "./synthetic.ts";

const dist = "dist";
const found: Violation[] = [];
const pages = listFiles(dist, (path) => path.endsWith(".html"));

const rolePageSizes: { page: string; gzip: number }[] = [];
const indexable: string[] = [];
const noindex: string[] = [];
for (const page of pages) {
  const relative = page.slice(dist.length + 1);
  const html = readText(page);
  found.push(...htmlViolations(relative, html));
  found.push(...hostViolations(relative, "html", html));
  if (relative.startsWith("role/")) {
    rolePageSizes.push({ page: relative, gzip: gzipBytes(html) });
  }
  const image = imagePathOf(html);
  found.push(...imageViolations(relative, image, image === undefined ? undefined : readBytes(`${dist}${image}`)));
  (html.includes('<meta name="robots" content="noindex"') ? noindex : indexable).push(addressOfPage(relative));
}

found.push(...rolePageViolations(rolePageSizes, ROLE_PAGE_GZIP_BYTES));

const assets = listFiles(`${dist}/_astro`);
for (const asset of assets) {
  if (asset.endsWith(".css")) {
    found.push(...hostViolations(asset, "css", readText(asset)));
  }
  if (asset.endsWith(".js")) {
    const script = readText(asset);
    found.push(...hostViolations(asset, "js", script));
    found.push(...storageViolations(asset, script));
  }
}
found.push(...hostViolations("sitemap.xml", "html", ""));
found.push(...sitemapViolations(readText(`${dist}/sitemap.xml`), indexable, noindex));

function scriptClosure(entry: string, seen: Set<string>): void {
  const path = entry.replace(/^\//, "");
  const file = `${dist}/${path}`;
  if (seen.has(file)) {
    return;
  }
  seen.add(file);
  for (const match of readText(file).matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) {
    scriptClosure(`_astro/${match[1] ?? ""}`, seen);
  }
}

const listHtml = readText(`${dist}/index.html`);
const scripts = new Set<string>();
for (const match of listHtml.matchAll(/<script[^>]*src="([^"]+\.js)"/g)) {
  scriptClosure(match[1] ?? "", scripts);
}
for (const match of listHtml.matchAll(/import\s*["'](\/_astro\/[^"']+\.js)["']/g)) {
  scriptClosure(match[1] ?? "", scripts);
}
const styles = [...listHtml.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => `${dist}${match[1] ?? ""}`);
const inlineStyles = [...listHtml.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? "").join("");
const latinFont = assets.find((asset) => /inter-latin-wght-normal\..*\.woff2$/.test(asset));

const figures = {
  htmlGzip: gzipBytes(listHtml),
  cssGzip: styles.reduce((total, style) => total + gzipBytes(readText(style)), 0) + (inlineStyles === "" ? 0 : gzipBytes(inlineStyles)),
  scriptGzip: [...scripts].reduce((total, script) => total + gzipBytes(readText(script)), 0),
  rolesGzip: gzipBytes(encodeRoleList(syntheticRoles(ROLE_COUNT_FOR_SIZE))),
  fontBytes: latinFont === undefined ? 0 : (readBytes(latinFont)?.length ?? 0),
};
found.push(...sizeViolations(figures, { firstView: FIRST_VIEW_GZIP_BYTES, html: HTML_RESPONSE_GZIP_BYTES, script: SCRIPT_GZIP_BYTES, font: FONT_FILE_BYTES }));

const firstView = figures.htmlGzip + figures.cssGzip + figures.scriptGzip + figures.rolesGzip;
const largestRolePage = Math.max(0, ...rolePageSizes.map((size) => size.gzip));
console.log(`role pages: ${rolePageSizes.length}, largest ${largestRolePage} B gzip of ${ROLE_PAGE_GZIP_BYTES}`);
console.log(`pages: ${pages.length} (${indexable.length} indexable, ${noindex.length} noindex)`);
console.log(`list page gzip: html ${figures.htmlGzip} B, style ${figures.cssGzip} B, script ${figures.scriptGzip} B (budget ${SCRIPT_GZIP_BYTES}), roles at ${ROLE_COUNT_FOR_SIZE} ${figures.rolesGzip} B`);
console.log(`first view ${firstView} B of ${FIRST_VIEW_GZIP_BYTES}; font ${figures.fontBytes} B (own budget ${FONT_FILE_BYTES}, cached)`);

if (found.length > 0) {
  for (const violation of found) {
    console.error(`${violation.file}: ${violation.message}`);
  }
  console.error(`\n${found.length} problem(s) in the built site.`);
  process.exit(1);
}
console.log("built site: every page, image, host, size and sitemap check passes");
