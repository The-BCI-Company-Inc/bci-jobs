export const USER_AGENT = "bci.jobs open job index, https://bci.jobs";
export const MIN_GAP_MILLISECONDS = 2000;
export const MAX_BODY_CHARACTERS = 6 * 1024 * 1024;
const AGENT_TOKEN = "bci.jobs";

export interface RobotsRule {
  readonly allow: boolean;
  readonly path: string;
}

export interface RobotsRules {
  readonly rules: readonly RobotsRule[];
  readonly crawlDelaySeconds: number;
  readonly blocksEverything: boolean;
}

export type RobotsAnswer = { readonly kind: "rules"; readonly rules: RobotsRules } | { readonly kind: "retry-later" };

const ALLOW_ALL: RobotsRules = { rules: [], crawlDelaySeconds: 0, blocksEverything: false };
const BLOCK_ALL: RobotsRules = { rules: [], crawlDelaySeconds: 0, blocksEverything: true };

interface Group {
  readonly agents: string[];
  readonly rules: RobotsRule[];
  crawlDelaySeconds: number;
}

export function parseRobots(text: string): RobotsRules {
  const groups: Group[] = [];
  let current: Group | null = null;
  let collectingAgents = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon === -1) {
      continue;
    }
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === "user-agent") {
      if (current === null || !collectingAgents) {
        current = { agents: [], rules: [], crawlDelaySeconds: 0 };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      collectingAgents = true;
    } else if (current !== null) {
      collectingAgents = false;
      if (field === "allow" || field === "disallow") {
        current.rules.push({ allow: field === "allow", path: value });
      } else if (field === "crawl-delay") {
        const seconds = Number.parseFloat(value);
        current.crawlDelaySeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
      }
    }
  }
  const named = groups.filter((group) => group.agents.some((agent) => agent !== "*" && AGENT_TOKEN.includes(agent)));
  const chosen = named.length > 0 ? named : groups.filter((group) => group.agents.includes("*"));
  const rules = chosen.flatMap((group) => group.rules);
  const crawlDelaySeconds = Math.max(0, ...chosen.map((group) => group.crawlDelaySeconds));
  return { rules, crawlDelaySeconds, blocksEverything: false };
}

export function robotsFromResponse(status: number, body: string): RobotsAnswer {
  if (status >= 200 && status < 300) {
    return { kind: "rules", rules: parseRobots(body) };
  }
  if (status === 401 || status === 403) {
    return { kind: "rules", rules: BLOCK_ALL };
  }
  if (status >= 400 && status < 500 && status !== 429) {
    return { kind: "rules", rules: ALLOW_ALL };
  }
  return { kind: "retry-later" };
}

function pathMatches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const expression = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${expression}${anchored ? "$" : ""}`).test(path);
}

export function isAllowed(robots: RobotsRules, path: string): boolean {
  if (robots.blocksEverything) {
    return false;
  }
  let best: RobotsRule | null = null;
  for (const rule of robots.rules) {
    if (rule.path === "" || !pathMatches(rule.path, path)) {
      continue;
    }
    if (best === null || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) {
      best = rule;
    }
  }
  return best === null || best.allow;
}

export interface Clock {
  now(): number;
  sleep(milliseconds: number): Promise<void>;
}

export class HostPacer {
  private readonly nextSlot = new Map<string, number>();
  private readonly clock: Clock;
  private readonly gapMilliseconds: number;

  constructor(clock: Clock, gapMilliseconds: number = MIN_GAP_MILLISECONDS) {
    this.clock = clock;
    this.gapMilliseconds = gapMilliseconds;
  }

  async wait(host: string, extraGapMilliseconds = 0): Promise<void> {
    const now = this.clock.now();
    const slot = Math.max(now, this.nextSlot.get(host) ?? now);
    this.nextSlot.set(host, slot + Math.max(this.gapMilliseconds, extraGapMilliseconds));
    if (slot > now) {
      await this.clock.sleep(slot - now);
    }
  }
}

export interface TransportResponse {
  readonly status: number;
  header(name: string): string | null;
  text(): Promise<string>;
}

export interface RequestInit {
  readonly method: "POST";
  readonly body: string;
}

export type Transport = (url: string, headers: Readonly<Record<string, string>>, init?: RequestInit) => Promise<TransportResponse>;

export type Outcome =
  | { readonly kind: "ok"; readonly status: number; readonly body: string; readonly etag: string | null }
  | { readonly kind: "not-modified" }
  | { readonly kind: "missing"; readonly status: number }
  | { readonly kind: "disallowed" }
  | { readonly kind: "stopped"; readonly status: number }
  | { readonly kind: "error"; readonly message: string };

export interface ConductEvent {
  readonly host: string;
  readonly kind: "host.stopped" | "host.disallowed" | "host.robots-unreadable";
  readonly status: number;
}

export class PoliteClient {
  readonly events: ConductEvent[] = [];
  private readonly pacer: HostPacer;
  private readonly robots = new Map<string, Promise<RobotsAnswer>>();
  private readonly stoppedHosts = new Map<string, number>();
  private readonly transport: Transport;
  private readonly documentedApiHosts: ReadonlySet<string>;

  constructor(clock: Clock, transport: Transport, gapMilliseconds: number = MIN_GAP_MILLISECONDS, documentedApiHosts: ReadonlySet<string> = new Set()) {
    this.documentedApiHosts = documentedApiHosts;
    this.pacer = new HostPacer(clock, gapMilliseconds);
    this.transport = transport;
  }

  private async request(url: string, extra: Readonly<Record<string, string>>, extraGapMilliseconds: number, init?: RequestInit): Promise<TransportResponse> {
    await this.pacer.wait(new URL(url).host, extraGapMilliseconds);
    return this.transport(url, { "User-Agent": USER_AGENT, Accept: "*/*", ...extra }, init);
  }

  private robotsFor(origin: string): Promise<RobotsAnswer> {
    const known = this.robots.get(origin);
    if (known !== undefined) {
      return known;
    }
    const pending = (async (): Promise<RobotsAnswer> => {
      try {
        const response = await this.request(`${origin}/robots.txt`, {}, 0);
        return robotsFromResponse(response.status, response.status === 200 ? await response.text() : "");
      } catch {
        return { kind: "retry-later" };
      }
    })();
    this.robots.set(origin, pending);
    return pending;
  }

  async get(url: string, headers: Readonly<Record<string, string>> = {}): Promise<Outcome> {
    return this.send(url, headers);
  }

  async post(url: string, json: string, headers: Readonly<Record<string, string>> = {}): Promise<Outcome> {
    return this.send(url, { "Content-Type": "application/json", ...headers }, { method: "POST", body: json });
  }

  private async send(url: string, headers: Readonly<Record<string, string>>, init?: RequestInit): Promise<Outcome> {
    const target = new URL(url);
    const stoppedStatus = this.stoppedHosts.get(target.host);
    if (stoppedStatus !== undefined) {
      return { kind: "stopped", status: stoppedStatus };
    }
    const answer: RobotsAnswer = this.documentedApiHosts.has(target.host) ? { kind: "rules", rules: ALLOW_ALL } : await this.robotsFor(target.origin);
    if (answer.kind === "retry-later") {
      this.events.push({ host: target.host, kind: "host.robots-unreadable", status: 0 });
      return { kind: "error", message: `robots.txt of ${target.host} could not be read, so nothing is read from it this run` };
    }
    if (!isAllowed(answer.rules, `${target.pathname}${target.search}`)) {
      this.events.push({ host: target.host, kind: "host.disallowed", status: 0 });
      return { kind: "disallowed" };
    }
    let response: TransportResponse;
    try {
      response = await this.request(url, headers, answer.rules.crawlDelaySeconds * 1000, init);
    } catch (error) {
      return { kind: "error", message: error instanceof Error ? error.message : String(error) };
    }
    if (response.status === 403 || response.status === 429) {
      this.stoppedHosts.set(target.host, response.status);
      this.events.push({ host: target.host, kind: "host.stopped", status: response.status });
      return { kind: "stopped", status: response.status };
    }
    if (response.status === 304) {
      return { kind: "not-modified" };
    }
    if (response.status === 404 || response.status === 410) {
      return { kind: "missing", status: response.status };
    }
    if (response.status < 200 || response.status >= 300) {
      return { kind: "error", message: `${target.host} answered ${response.status}` };
    }
    const body = await response.text();
    if (body.length > MAX_BODY_CHARACTERS) {
      return { kind: "error", message: `${target.host} sent ${body.length} characters; over the ${MAX_BODY_CHARACTERS} cap, so it is refused before parsing` };
    }
    return { kind: "ok", status: response.status, body, etag: response.header("etag") };
  }
}
