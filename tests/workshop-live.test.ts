import { describe, expect, test } from "vitest";
import { LIVE_P95_SECONDS, MIN_TRIALS_FOR_P95, liveFindings, p95, type LiveObservation } from "../workshop/live-rules.ts";
import { parseCurlAnswer } from "../workshop/live-fetch.ts";
import { run } from "../workshop/run.ts";

const good: LiveObservation = {
  origin: "https://bci.jobs",
  snapshotStatus: 200,
  snapshotKey: "snapshots/a.json",
  builtKey: "snapshots/a.json",
  openInSnapshot: 40,
  openInList: 40,
  samplePageGzipBytes: 6000,
  samplePageStatus: 200,
  closedPageStatus: 410,
  answers: [{ path: "/", status: 200, expected: 200 }],
  pages: [{ path: "/", cacheControl: "public, max-age=0", contentSecurityPolicy: null, hasBeacon: true }],
  outbound: { status: 302, location: "https://example.com/o?utm_source=bci.jobs" },
  www: { status: 301, location: "https://bci.jobs/" },
  sitemapLocations: 50,
  budgetBytes: 12288,
  liveSeconds: [],
};

describe("what the live check refuses", () => {
  test("a site that matches its snapshot passes", () => {
    expect(liveFindings(good)).toEqual([]);
  });

  test("nothing published, a site built from an older list, and a list of another size are each said", () => {
    expect(liveFindings({ ...good, snapshotStatus: 404 })[0]).toContain("nothing is published");
    expect(liveFindings({ ...good, builtKey: "snapshots/old.json" })[0]).toContain("live list is behind");
    expect(liveFindings({ ...good, openInList: 39 })[0]).toContain("39 open roles");
  });

  test("a heavy role page, a closed role that is not gone, a page that does not answer and a short sitemap are each said", () => {
    expect(liveFindings({ ...good, samplePageGzipBytes: 20000 })[0]).toContain("over the 12288 budget");
    expect(liveFindings({ ...good, closedPageStatus: 200 })[0]).toContain("not 410");
    expect(liveFindings({ ...good, answers: [{ path: "/status", status: 404, expected: 200 }] })[0]).toContain("/status answered 404 to a browser, not 200");
    expect(liveFindings({ ...good, sitemapLocations: 10 })[0]).toContain("fewer than the 40");
  });

  test("a page without the analytics beacon, one that forbids transforming, and a policy that blocks it are each said", () => {
    expect(liveFindings({ ...good, pages: [{ path: "/", cacheControl: null, contentSecurityPolicy: null, hasBeacon: false }] })[0]).toContain("carries no Web Analytics beacon");
    expect(liveFindings({ ...good, pages: [{ path: "/", cacheControl: "no-transform", contentSecurityPolicy: null, hasBeacon: true }] })[0]).toContain("no-transform");
    expect(liveFindings({ ...good, pages: [{ path: "/", cacheControl: null, contentSecurityPolicy: "default-src 'self'", hasBeacon: true }] })[0]).toContain("content policy");
    expect(liveFindings({ ...good, pages: [{ path: "/", cacheControl: null, contentSecurityPolicy: "script-src static.cloudflareinsights.com", hasBeacon: true }] })).toEqual([]);
  });

  test("an Apply address that does not redirect with the source is said", () => {
    expect(liveFindings({ ...good, outbound: { status: 404, location: null } })[0]).toContain("answered 404");
    expect(liveFindings({ ...good, outbound: { status: 302, location: "https://example.com/o" } })[0]).toContain("utm_source=bci.jobs");
    expect(liveFindings({ ...good, outbound: null })).toEqual([]);
  });

  test("www that does not move to the apex, or does not answer, is said", () => {
    expect(liveFindings({ ...good, www: { status: 200, location: null } })[0]).toContain("not a 301 to https://bci.jobs/");
    expect(liveFindings({ ...good, www: { status: 301, location: "https://example.com/" } })[0]).toContain("www answered 301");
    expect(liveFindings({ ...good, www: null })).toEqual([]);
  });

  test("the fifteen-minute promise is judged only once there are enough publishes to have a 95th percentile", () => {
    const slow = Array.from({ length: MIN_TRIALS_FOR_P95 }, () => LIVE_P95_SECONDS + 60);
    expect(liveFindings({ ...good, liveSeconds: slow })[0]).toContain("95th percentile");
    expect(liveFindings({ ...good, liveSeconds: slow.slice(1) })).toEqual([]);
  });

  test("the 95th percentile of twenty is the nineteenth, not the largest", () => {
    const values = Array.from({ length: 20 }, (_, index) => index + 1);
    expect(p95(values)).toBe(19);
    expect(p95([])).toBeNull();
  });
});

describe("the first deploy's placeholder", () => {
  test("is written only when asked for, so a failing build can never deploy it by accident", () => {
    expect(run("node", ["workshop/bootstrap-site.ts"], { BOOTSTRAP: "0" }).ok).toBe(false);
  });

  test("replaces what was in the site folder, so a stale build can never ship beside it", () => {
    const listing = run("sh", ["-c", 'd=$(mktemp -d); touch "$d/stale.html"; node workshop/bootstrap-site.ts "$d" >/dev/null; ls "$d"; rm -rf "$d"'], { BOOTSTRAP: "1" }).output;
    expect(listing.split("\n").filter((name) => name !== "")).toEqual(["404.html", "index.html"]);
  });
});

describe("a page read through the resolver when the laptop cannot find the host", () => {
  test("the status, a header in any case and the body are taken from what curl prints", () => {
    const answer = parseCurlAnswer("HTTP/2 200 \r\nContent-Type: text/plain\r\nX-Snapshot-Key: snapshots/a.json\r\n\r\nhello\n\nworld");
    expect(answer.status).toBe(200);
    expect(answer.header("x-snapshot-key")).toBe("snapshots/a.json");
    expect(answer.header("missing")).toBeNull();
    expect(answer.text).toBe("hello\n\nworld");
  });
});

describe("the checks a production build runs", () => {
  test("are the fast static ones: no lint and no tests, so a slow build container can never block a publish", () => {
    const result = run("node", ["workshop/check.ts", "--for-build"]);
    expect(result.ok).toBe(true);
    expect(result.output).toContain("parts, names and wiring");
    expect(result.output).not.toContain("lint (");
    expect(result.output).not.toMatch(/\btests\b/);
  });
});
