import { asFields, asList, textField } from "../src/core/door.ts";
import { run } from "./run.ts";

export interface LiveAnswer {
  readonly status: number;
  readonly text: string;
  readonly header: (name: string) => string | null;
}

const RESOLVER = "https://1.1.1.1/dns-query";
const ADDRESS_RECORD = 1;

async function addressOf(host: string): Promise<string> {
  const response = await fetch(`${RESOLVER}?name=${host}&type=A`, { headers: { accept: "application/dns-json" } });
  const answers = asList(asFields(await response.json(), "dns answer")["Answer"], "dns answer.Answer").map((entry, index) => asFields(entry, `Answer[${index}]`));
  const record = answers.find((entry) => entry["type"] === ADDRESS_RECORD);
  if (record === undefined) {
    throw new Error(`${host} has no address record at ${RESOLVER}.`);
  }
  return textField(record, "data", "Answer");
}

export function parseCurlAnswer(output: string): LiveAnswer {
  const split = output.search(/\r?\n\r?\n/);
  const head = output.slice(0, split).split(/\r?\n/);
  const status = Number(/^HTTP\/\S+ (\d{3})/.exec(head[0] ?? "")?.[1] ?? "0");
  const headers = new Map(head.slice(1).map((line) => [line.slice(0, line.indexOf(":")).toLowerCase(), line.slice(line.indexOf(":") + 1).trim()] as const));
  return { status, text: output.slice(split).replace(/^\r?\n\r?\n/, ""), header: (name) => headers.get(name.toLowerCase()) ?? null };
}

async function throughResolver(url: URL, headers: readonly string[], method = "GET"): Promise<LiveAnswer> {
  const address = await addressOf(url.hostname);
  const result = run("curl", ["-sS", ...(method === "HEAD" ? ["-I"] : ["-i"]), "--max-time", "60", ...headers.flatMap((header) => ["-H", header]), "--resolve", `${url.hostname}:443:${address}`, url.href]);
  if (!result.ok) {
    throw new Error(`curl could not read ${url.href}: ${result.output.slice(0, 200)}`);
  }
  return parseCurlAnswer(result.output);
}

const NAVIGATION_HEADERS: Readonly<Record<string, string>> = { accept: "text/html", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

export async function fetchLive(address: string, asBrowserPage = false): Promise<LiveAnswer> {
  const url = new URL(address);
  const sent = { "cache-control": "no-cache", ...(asBrowserPage ? NAVIGATION_HEADERS : {}) };
  try {
    const response = await fetch(url, { headers: sent });
    return { status: response.status, text: await response.text(), header: (name) => response.headers.get(name) };
  } catch {
    return throughResolver(url, Object.entries(sent).map(([name, value]) => `${name}: ${value}`));
  }
}

export async function fetchWithoutFollowing(address: string, method = "GET"): Promise<LiveAnswer> {
  const url = new URL(address);
  try {
    const response = await fetch(url, { method, redirect: "manual", headers: { "cache-control": "no-cache" } });
    return { status: response.status, text: "", header: (name) => response.headers.get(name) };
  } catch {
    return throughResolver(url, ["cache-control: no-cache"], method);
  }
}
