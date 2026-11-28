import { describe, expect, test } from "vitest";
import { MAX_BODY_CHARACTERS, MIN_GAP_MILLISECONDS, PoliteClient, USER_AGENT, isAllowed, parseRobots, robotsFromResponse, type Clock, type Outcome, type TransportResponse } from "../../worker/conduct.ts";

interface Call {
  readonly url: string;
  readonly at: number;
  readonly headers: Readonly<Record<string, string>>;
}

function world(answers: Readonly<Record<string, { status: number; body?: string; etag?: string }>>, documented: ReadonlySet<string> = new Set()): {
  client: PoliteClient;
  calls: Call[];
  run: <T>(pending: Promise<T>) => Promise<T>;
  get: (url: string, headers?: Readonly<Record<string, string>>) => Promise<Outcome>;
} {
  let now = 1_000_000;
  const timers: { at: number; wake: () => void }[] = [];
  const clock: Clock = {
    now: () => now,
    sleep: (milliseconds) =>
      new Promise<void>((resolve) => {
        timers.push({ at: now + milliseconds, wake: resolve });
      }),
  };
  const calls: Call[] = [];
  const client = new PoliteClient(
    clock,
    (url, headers): Promise<TransportResponse> => {
      calls.push({ url, at: now, headers });
      const answer = answers[url] ?? { status: 404 };
      return Promise.resolve({ status: answer.status, header: (name) => (name.toLowerCase() === "etag" ? (answer.etag ?? null) : null), text: () => Promise.resolve(answer.body ?? "") });
    },
    undefined,
    documented,
  );
  const run = async <T>(pending: Promise<T>): Promise<T> => {
    const state = { finished: false };
    const watched = pending.finally(() => {
      state.finished = true;
    });
    while (!state.finished) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      const next = timers.sort((left, right) => left.at - right.at).shift();
      if (next !== undefined) {
        now = Math.max(now, next.at);
        next.wake();
      }
    }
    return watched;
  };
  const get = (url: string, headers: Readonly<Record<string, string>> = {}): Promise<Outcome> => run(client.get(url, headers));
  return { client, calls, run, get };
}

const SCHEME = "https";
const HOST = `${SCHEME}://example.com`;
const OTHER = `${SCHEME}://bci.jobs`;

describe("robots.txt decides what is read", () => {
  test("rules for our name win over the star group, the longest match wins, and an empty Disallow allows", () => {
    const robots = parseRobots("User-agent: *\nDisallow: /\n\nUser-agent: bci.jobs\nDisallow: /private\nAllow: /private/open\nCrawl-delay: 5\n");
    expect(isAllowed(robots, "/jobs")).toBe(true);
    expect(isAllowed(robots, "/private/x")).toBe(false);
    expect(isAllowed(robots, "/private/open/x")).toBe(true);
    expect(robots.crawlDelaySeconds).toBe(5);
    expect(isAllowed(parseRobots("User-agent: *\nDisallow:\n"), "/anything")).toBe(true);
    expect(isAllowed(parseRobots("User-agent: *\nDisallow: /*.json$\n"), "/a/b.json")).toBe(false);
  });

  test("a 401 or 403 on robots.txt counts as disallow, a 404 as allow, a server error as try later", () => {
    const blocked = robotsFromResponse(401, "");
    expect(blocked.kind === "rules" && isAllowed(blocked.rules, "/jobs")).toBe(false);
    const forbidden = robotsFromResponse(403, "");
    expect(forbidden.kind === "rules" && isAllowed(forbidden.rules, "/jobs")).toBe(false);
    const absent = robotsFromResponse(404, "");
    expect(absent.kind === "rules" && isAllowed(absent.rules, "/jobs")).toBe(true);
    expect(robotsFromResponse(503, "").kind).toBe("retry-later");
    expect(robotsFromResponse(429, "").kind).toBe("retry-later");
  });
});

describe("the polite client", () => {
  test("a board whose robots file answers 403 is never read", async () => {
    const { calls, get } = world({ [`${HOST}/robots.txt`]: { status: 403 }, [`${HOST}/list`]: { status: 200, body: "[]" } });
    expect(await get(`${HOST}/list`)).toEqual({ kind: "disallowed" });
    expect(calls.map((call) => call.url)).toEqual([`${HOST}/robots.txt`]);
  });

  test("a path robots disallows is not requested, and the rest of the host still is", async () => {
    const { calls, get } = world({ [`${HOST}/robots.txt`]: { status: 200, body: "User-agent: *\nDisallow: /secret\n" }, [`${HOST}/list`]: { status: 200, body: "ok" } });
    expect(await get(`${HOST}/secret/x`)).toEqual({ kind: "disallowed" });
    expect((await get(`${HOST}/list`)).kind).toBe("ok");
    expect(calls.some((call) => call.url.includes("/secret"))).toBe(false);
  });

  test("two requests to one host are at least two seconds apart, robots included, and other hosts do not wait", async () => {
    const { client, calls, run } = world({ [`${HOST}/a`]: { status: 200, body: "a" }, [`${HOST}/b`]: { status: 200, body: "b" }, [`${OTHER}/c`]: { status: 200, body: "c" } });
    await run(Promise.all([client.get(`${HOST}/a`), client.get(`${HOST}/b`), client.get(`${OTHER}/c`)]));
    const mine = calls.filter((call) => call.url.startsWith(HOST)).map((call) => call.at);
    expect(mine.length).toBeGreaterThanOrEqual(3);
    for (let index = 1; index < mine.length; index += 1) {
      expect((mine[index] ?? 0) - (mine[index - 1] ?? 0)).toBeGreaterThanOrEqual(MIN_GAP_MILLISECONDS);
    }
    const other = calls.filter((call) => call.url.startsWith(OTHER)).map((call) => call.at);
    expect(Math.min(...other)).toBe(Math.min(...calls.map((call) => call.at)));
  });

  test("a Crawl-delay longer than two seconds is obeyed", async () => {
    const { calls, get } = world({ [`${HOST}/robots.txt`]: { status: 200, body: "User-agent: *\nCrawl-delay: 6\n" }, [`${HOST}/a`]: { status: 200, body: "a" }, [`${HOST}/b`]: { status: 200, body: "b" } });
    await get(`${HOST}/a`);
    await get(`${HOST}/b`);
    const [first, second] = calls.filter((call) => !call.url.endsWith("robots.txt"));
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThanOrEqual(6000);
  });

  test("every request names the project, and a stored ETag is sent back as a conditional request", async () => {
    const { calls, get } = world({ [`${HOST}/list`]: { status: 304 } });
    expect(await get(`${HOST}/list`, { "If-None-Match": '"abc"' })).toEqual({ kind: "not-modified" });
    expect(calls.every((call) => call.headers["User-Agent"] === USER_AGENT)).toBe(true);
    expect(calls.find((call) => call.url.endsWith("/list"))?.headers["If-None-Match"]).toBe('"abc"');
    expect(USER_AGENT).toContain("https://bci.jobs");
  });

  test("a 403 or a 429 stops that host for the run, records why, and nothing more is sent to it", async () => {
    const { client, calls, get } = world({ [`${HOST}/a`]: { status: 429 }, [`${HOST}/b`]: { status: 200, body: "b" } });
    expect(await get(`${HOST}/a`)).toEqual({ kind: "stopped", status: 429 });
    const before = calls.length;
    expect(await get(`${HOST}/b`)).toEqual({ kind: "stopped", status: 429 });
    expect(calls.length).toBe(before);
    expect(client.events).toContainEqual({ host: "example.com", kind: "host.stopped", status: 429 });
  });

  test("a 404 is missing, a server error is an error, and a body over the cap is refused", async () => {
    const { get } = world({ [`${HOST}/gone`]: { status: 404 }, [`${HOST}/down`]: { status: 502 }, [`${HOST}/huge`]: { status: 200, body: "x".repeat(MAX_BODY_CHARACTERS + 1) } });
    expect(await get(`${HOST}/gone`)).toEqual({ kind: "missing", status: 404 });
    expect((await get(`${HOST}/down`)).kind).toBe("error");
    const huge = await get(`${HOST}/huge`);
    expect(huge.kind === "error" && huge.message).toContain("cap");
  });

  test("a host with a documented public API is read without robots.txt, and still stops on a 429", async () => {
    const answers = { [`${HOST}/robots.txt`]: { status: 401 }, [`${HOST}/api`]: { status: 200, body: "ok" }, [`${HOST}/limited`]: { status: 429 } };
    const { calls, get } = world(answers, new Set(["example.com"]));
    expect((await get(`${HOST}/api`)).kind).toBe("ok");
    expect(calls.map((call) => call.url)).toEqual([`${HOST}/api`]);
    expect(await get(`${HOST}/limited`)).toEqual({ kind: "stopped", status: 429 });
  });

  test("the same host without that basis is not read when robots.txt says 401", async () => {
    const { get } = world({ [`${HOST}/robots.txt`]: { status: 401 }, [`${HOST}/api`]: { status: 200, body: "ok" } });
    expect(await get(`${HOST}/api`)).toEqual({ kind: "disallowed" });
  });

  test("a robots file that cannot be read means nothing is read from the host this run", async () => {
    const { calls, get } = world({ [`${HOST}/robots.txt`]: { status: 503 }, [`${HOST}/list`]: { status: 200, body: "[]" } });
    expect((await get(`${HOST}/list`)).kind).toBe("error");
    expect(calls.map((call) => call.url)).toEqual([`${HOST}/robots.txt`]);
  });

  test("robots.txt is asked for once per host, however many roles are read", async () => {
    const { calls, get } = world({ [`${HOST}/a`]: { status: 200, body: "a" }, [`${HOST}/b`]: { status: 200, body: "b" } });
    await get(`${HOST}/a`);
    await get(`${HOST}/b`);
    expect(calls.filter((call) => call.url.endsWith("/robots.txt"))).toHaveLength(1);
  });
});
