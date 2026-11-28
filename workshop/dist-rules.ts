import { asFields } from "../src/core/door.ts";
import { gzipSync } from "node:zlib";
import { isRoleAddress } from "../src/core/address.ts";
import { MIN_SLICE_ROLES, isSliceAddress } from "../src/core/slices.ts";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { type Violation } from "./rules.ts";

export function gzipBytes(content: string | Uint8Array): number {
  return gzipSync(content, { level: 9 }).length;
}

export function addressOfPage(distPath: string): string {
  const withoutIndex = distPath.replace(/index\.html$/, "").replace(/\.html$/, "/");
  return withoutIndex.startsWith("/") ? withoutIndex : `/${withoutIndex}`;
}

function attributeOf(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match?.[1];
}

function metaContent(html: string, key: "name" | "property", value: string): string | undefined {
  for (const tag of html.match(/<meta\s[^>]*>/g) ?? []) {
    if (attributeOf(tag, key) === value) {
      return attributeOf(tag, "content");
    }
  }
  return undefined;
}

const ENTITIES: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

function decoded(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

function plainText(html: string): string {
  return decoded(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function structuredDataViolations(address: string, html: string): string[] {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? "");
  if (blocks.length === 0) {
    return [];
  }
  if (!isRoleAddress(address)) {
    return ["Carries structured data, which belongs only on a single role's page."];
  }
  if (blocks.length > 1) {
    return [`Carries ${blocks.length} structured data blocks; a role page has one.`];
  }
  if (html.includes("This role closed on")) {
    return ["A closed role carries job markup; it must carry none."];
  }
  const found: string[] = [];
  const posting: unknown = JSON.parse(blocks[0] ?? "null");
  const fields = asFields(posting, "structured data");
  if (fields["@type"] !== "JobPosting") {
    return [`Structured data is a ${String(fields["@type"])}, not a JobPosting.`];
  }
  if ("baseSalary" in fields) {
    found.push("The job markup carries baseSalary, which this site never states.");
  }
  if (fields["directApply"] !== false) {
    found.push("The job markup must say directApply false, because the application happens at the employer's own page.");
  }
  const heading = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "";
  if (fields["title"] !== plainText(heading)) {
    found.push(`The job markup title ${JSON.stringify(fields["title"])} is not the page's title ${JSON.stringify(plainText(heading))}.`);
  }
  const page = plainText(html.replace(/<head>[\s\S]*?<\/head>/, ""));
  if ("validThrough" in fields && !page.includes(`Apply by ${String(fields["validThrough"])}`)) {
    found.push(`The job markup carries validThrough ${JSON.stringify(fields["validThrough"])}, which the page does not state as its "Apply by" day.`);
  }
  const description = typeof fields["description"] === "string" ? fields["description"] : "";
  for (const piece of description.matchAll(/<(?:h3|p|li)>([\s\S]*?)<\/(?:h3|p|li)>/g)) {
    const text = plainText(piece[1] ?? "");
    if (!page.includes(text)) {
      found.push(`The job markup says "${text.slice(0, 60)}" which is not text on the page; markup must repeat only what a visitor can read.`);
      break;
    }
  }
  if (description.trim() === "") {
    found.push("The job markup has no description.");
  }
  return found;
}

export function htmlViolations(page: string, html: string): Violation[] {
  const found: Violation[] = [];
  const fail = (message: string): void => {
    found.push({ file: page, message });
  };
  const address = addressOfPage(page);
  const headings = (html.match(/<h1[\s>]/g) ?? []).length;
  if (headings !== 1) {
    fail(`Has ${headings} <h1> elements; every page has exactly one. Make the page's name the only h1.`);
  }
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
  if (title.trim() === "") {
    fail("Has no <title>. Every page says what it is in its title.");
  }
  const description = metaContent(html, "name", "description") ?? "";
  if (description.trim() === "") {
    fail('Has no <meta name="description">. Every page describes itself in one or two sentences.');
  } else if (description.length > 200) {
    fail(`Description is ${description.length} characters; keep it to 200 or fewer.`);
  }
  const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
  if (canonical === undefined) {
    fail('Has no <link rel="canonical">. Every page names its one address.');
  } else if (canonical !== `${SITE_ORIGIN}${address}`) {
    fail(`Canonical is ${canonical} but the page is at ${address}. The canonical is the site origin plus the page's own address.`);
  }
  if (address.startsWith("/role/") && !isRoleAddress(address)) {
    fail(`Role address ${address} is not /role/<lower-case-words-with-hyphens>/.`);
  }
  if (!/<html lang="[a-z-]+"/.test(html)) {
    fail('<html> has no lang attribute.');
  }
  if (metaContent(html, "name", "viewport") === undefined) {
    fail("Has no viewport meta.");
  }
  const image = metaContent(html, "property", "og:image");
  if (!image?.startsWith(`${SITE_ORIGIN}/`)) {
    fail(`og:image is missing or not an absolute address on ${SITE_ORIGIN}.`);
  }
  if (metaContent(html, "property", "og:image:width") !== "1200" || metaContent(html, "property", "og:image:height") !== "630") {
    fail("og:image:width and og:image:height must be 1200 and 630.");
  }
  for (const message of structuredDataViolations(address, html)) {
    fail(message);
  }
  if (isSliceAddress(address)) {
    const listed = (html.match(/<a class="row"/g) ?? []).length;
    if (listed < MIN_SLICE_ROLES) {
      fail(`A slice page lists ${listed} roles; below ${MIN_SLICE_ROLES} it must not be built, and its address returns the list.`);
    }
    if (!/<a class="u" href="\/(\?[^"]*)?">Search and filter every open role<\/a>/.test(html)) {
      fail("A slice page must link into the filtered list.");
    }
  }
  const applies = (html.match(/data-apply/g) ?? []).length;
  if (applies > 1) {
    fail(`Has ${applies} Apply buttons; a role page has one, and a closed role has none.`);
  }
  for (const match of html.matchAll(/<a\b[^>]*\bdata-apply\b[^>]*>/g)) {
    const href = /\bhref="([^"]*)"/.exec(match[0])?.[1] ?? "";
    if (!/^\/out\/[a-z0-9-]+$/.test(href) || !/rel="[^"]*\bnofollow\b/.test(match[0])) {
      fail(`The Apply button goes to "${href}"; it must go to /out/<slug> with rel nofollow, so each click is counted and the target is the stored apply address.`);
    }
  }
  if (html.includes("This role closed on") && applies > 0) {
    fail("A closed role shows the date it closed in place of Apply; it must not offer Apply.");
  }
  return found;
}

export function imagePathOf(html: string): string | undefined {
  const image = metaContent(html, "property", "og:image");
  return image === undefined ? undefined : image.replace(SITE_ORIGIN, "");
}

export function pngDimensions(bytes: Uint8Array): { readonly width: number; readonly height: number } | undefined {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length < 24 || !signature.every((value, position) => bytes[position] === value)) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

export function imageViolations(page: string, imagePath: string | undefined, bytes: Uint8Array | undefined): Violation[] {
  if (imagePath === undefined) {
    return [{ file: page, message: "Has no link image address (og:image)." }];
  }
  if (bytes === undefined) {
    return [{ file: page, message: `Link image ${imagePath} was not built. Every address has an image at the path its og:image names.` }];
  }
  const size = pngDimensions(bytes);
  if (size === undefined) {
    return [{ file: page, message: `Link image ${imagePath} is not a PNG.` }];
  }
  if (size.width !== 1200 || size.height !== 630) {
    return [{ file: page, message: `Link image ${imagePath} is ${size.width}x${size.height}; it must be exactly 1200x630.` }];
  }
  return [];
}

const allowedHosts = new Set(["bci.jobs", "bci.inc", "www.bci.inc", "www.w3.org", "www.sitemaps.org"]);

function hostOf(url: string): string {
  return /^(?:https?:)?\/\/([^/:?#"'\s)]+)/.exec(url)?.[1]?.toLowerCase() ?? "";
}

export function hostViolations(file: string, kind: "html" | "css" | "js", text: string): Violation[] {
  const found: Violation[] = [];
  const check = (url: string, where: string): void => {
    const host = hostOf(url);
    if (host !== "" && !allowedHosts.has(host)) {
      found.push({ file, message: `${where} reaches ${host}. A page makes no request to another host: self-host it.` });
    }
  };
  if (kind === "html") {
    for (const tag of text.match(/<(?:script|img|source|iframe|video|audio|embed|object|link)\s[^>]*>/g) ?? []) {
      const rel = attributeOf(tag, "rel") ?? "";
      if (tag.startsWith("<link") && ["canonical", "alternate"].includes(rel)) {
        continue;
      }
      for (const name of ["src", "href", "srcset", "data"]) {
        const value = attributeOf(tag, name);
        if (value !== undefined) {
          check(value, `<${tag.slice(1, tag.indexOf(" "))} ${name}>`);
        }
      }
    }
    for (const form of text.match(/<form\s[^>]*>/g) ?? []) {
      const action = attributeOf(form, "action");
      if (action !== undefined) {
        check(action, "<form action>");
      }
    }
  }
  if (kind === "css") {
    for (const match of text.matchAll(/(?:url\(\s*["']?|@import\s+["'])(https?:)?\/\/[^"')\s]+/g)) {
      check(match[0].replace(/^(?:url\(\s*["']?|@import\s+["'])/, ""), "A stylesheet");
    }
  }
  if (kind === "js") {
    for (const match of text.matchAll(/["'`](https?:\/\/[^"'`\s]+)["'`]/g)) {
      check(match[1] ?? "", "A script");
    }
  }
  return found;
}

export function storageViolations(file: string, js: string): Violation[] {
  const found: Violation[] = [];
  for (const pattern of [/document\.cookie/, /\blocalStorage\b/, /\bsessionStorage\b/, /\bindexedDB\b/, /serviceWorker/]) {
    if (pattern.test(js)) {
      found.push({ file, message: `Shipped script uses ${pattern.source.replace(/\\b/g, "")}. The site sets no cookie and keeps nothing in the browser.` });
    }
  }
  return found;
}

export interface SizeFigures {
  readonly htmlGzip: number;
  readonly cssGzip: number;
  readonly scriptGzip: number;
  readonly rolesGzip: number;
  readonly fontBytes: number;
}

export function sizeViolations(figures: SizeFigures, budget: { firstView: number; html: number; script: number; font: number }): Violation[] {
  const found: Violation[] = [];
  const firstView = figures.htmlGzip + figures.cssGzip + figures.scriptGzip + figures.rolesGzip;
  if (figures.htmlGzip > budget.html) {
    found.push({ file: "/", message: `The list page's first response is ${figures.htmlGzip} bytes gzipped; the budget is ${budget.html}. Render only the first page of rows into the HTML.` });
  }
  if (firstView > budget.firstView) {
    found.push({ file: "/", message: `The first view (page, style, script and all roles) is ${firstView} bytes gzipped at 2,000 roles; the budget is ${budget.firstView}. Drop fields from the role list or shrink the script.` });
  }
  if (figures.scriptGzip > budget.script) {
    found.push({ file: "/", message: `Script is ${figures.scriptGzip} bytes gzipped; the budget is ${budget.script}.` });
  }
  if (figures.fontBytes > budget.font) {
    found.push({ file: "/", message: `The font file is ${figures.fontBytes} bytes; the budget is ${budget.font}. Subset it.` });
  }
  return found;
}

export interface RolePageSize {
  readonly page: string;
  readonly gzip: number;
}

export function rolePageViolations(pages: readonly RolePageSize[], budget: number): Violation[] {
  return pages
    .filter((page) => page.gzip > budget)
    .map((page) => ({
      file: page.page,
      message: `A role page is ${page.gzip} bytes gzipped; the budget is ${budget}. The text is longer than a page may carry: shorten the description at the door (src/core/html-door.ts) or raise the budget on purpose.`,
    }));
}

export function sitemapViolations(xml: string, indexablePages: readonly string[], noindexPages: readonly string[]): Violation[] {
  const found: Violation[] = [];
  const entries = [...xml.matchAll(/<url><loc>([^<]*)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?<\/url>/g)].map((match) => ({ loc: match[1] ?? "", lastmod: match[2] }));
  const locs = new Set(entries.map((entry) => entry.loc.replace(SITE_ORIGIN, "")));
  for (const page of indexablePages) {
    if (!locs.has(page)) {
      found.push({ file: "sitemap.xml", message: `Indexable page ${page} is missing from the sitemap.` });
    }
  }
  for (const page of noindexPages) {
    if (locs.has(page)) {
      found.push({ file: "sitemap.xml", message: `Page ${page} is noindex but is in the sitemap. List only pages that may be indexed.` });
    }
  }
  const known = new Set([...indexablePages, ...noindexPages]);
  for (const entry of entries) {
    if (!known.has(entry.loc.replace(SITE_ORIGIN, ""))) {
      found.push({ file: "sitemap.xml", message: `${entry.loc} is in the sitemap but is not a built page.` });
    }
    if (entry.lastmod === undefined || Number.isNaN(Date.parse(entry.lastmod))) {
      found.push({ file: "sitemap.xml", message: `${entry.loc} has no true lastmod (a date and time the page last changed).` });
    } else if (Date.parse(entry.lastmod) > Date.now()) {
      found.push({ file: "sitemap.xml", message: `${entry.loc} has a lastmod in the future.` });
    }
  }
  return found;
}
