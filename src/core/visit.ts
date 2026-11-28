export type PathKind = "home" | "role" | "role-data" | "role-list" | "data-file" | "llms" | "sitemap" | "robots";

export const PATH_KINDS: readonly PathKind[] = ["home", "role", "role-data", "role-list", "data-file", "llms", "sitemap", "robots"];

const ROLE_PAGE = /^\/role\/[a-z0-9-]+\/$/;
const ROLE_DATA = /^\/role\/[a-z0-9-]+\.(json|md)$/;
const FIXED: Readonly<Record<string, PathKind>> = {
  "/": "home",
  "/roles.json": "role-list",
  "/llms.txt": "llms",
  "/sitemap.xml": "sitemap",
  "/robots.txt": "robots",
};

export function pathKind(pathname: string): PathKind | null {
  const fixed = FIXED[pathname];
  if (fixed !== undefined) {
    return fixed;
  }
  if (ROLE_PAGE.test(pathname)) {
    return "role";
  }
  if (ROLE_DATA.test(pathname)) {
    return "role-data";
  }
  if (pathname.startsWith("/data/")) {
    return "data-file";
  }
  return null;
}

const KNOWN_CRAWLERS: readonly (readonly [string, string])[] = [
  ["googlebot", "googlebot"],
  ["google-extended", "google-extended"],
  ["bingbot", "bingbot"],
  ["duckduckbot", "duckduckbot"],
  ["applebot", "applebot"],
  ["yandex", "yandex"],
  ["baiduspider", "baidu"],
  ["gptbot", "gptbot"],
  ["oai-searchbot", "oai-searchbot"],
  ["chatgpt-user", "chatgpt-user"],
  ["claudebot", "claudebot"],
  ["claude-user", "claude-user"],
  ["claude-searchbot", "claude-searchbot"],
  ["perplexitybot", "perplexitybot"],
  ["perplexity-user", "perplexity-user"],
  ["ccbot", "ccbot"],
  ["bytespider", "bytespider"],
  ["amazonbot", "amazonbot"],
  ["meta-externalagent", "meta"],
  ["facebookexternalhit", "meta"],
  ["petalbot", "petalbot"],
  ["ahrefsbot", "ahrefsbot"],
  ["semrushbot", "semrushbot"],
  ["slackbot", "slackbot"],
  ["linkedinbot", "linkedinbot"],
  ["twitterbot", "twitterbot"],
];

const AUTOMATION = /\b(curl|wget|python|node|axios|go-http-client|java|okhttp|httpx|aiohttp|libwww|scrapy|headless|postman|ruby|php|deno|bun|undici|fetch)\b/;
const GENERIC_BOT = /(bot|spider|crawl|slurp)/;

export type ClientClass = string;

export function clientClass(userAgent: string | null): ClientClass {
  const agent = (userAgent ?? "").toLowerCase();
  const known = KNOWN_CRAWLERS.find(([marker]) => agent.includes(marker));
  if (known !== undefined) {
    return `crawler:${known[1]}`;
  }
  if (GENERIC_BOT.test(agent)) {
    return "crawler:other";
  }
  if (AUTOMATION.test(agent)) {
    return "agent";
  }
  if (agent.startsWith("mozilla/") && /(applewebkit|gecko|firefox)/.test(agent)) {
    return "browser";
  }
  return "other";
}

export interface Visit {
  readonly kind: PathKind;
  readonly country: string;
  readonly client: ClientClass;
}

export const UNKNOWN_COUNTRY = "??";

export function countryCode(value: string | null | undefined): string {
  return typeof value === "string" && /^[A-Z]{2}$/.test(value) ? value : UNKNOWN_COUNTRY;
}

export function visitOf(method: string, pathname: string, status: number, userAgent: string | null, country: string | null | undefined): Visit | null {
  if (method !== "GET" || status !== 200) {
    return null;
  }
  const kind = pathKind(pathname);
  return kind === null ? null : { kind, country: countryCode(country), client: clientClass(userAgent) };
}
