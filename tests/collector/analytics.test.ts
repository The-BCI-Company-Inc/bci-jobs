import { describe, expect, test } from "vitest";
import { type Visit } from "../../src/core/visit.ts";
import { recordVisit } from "../../worker/analytics.ts";
import { handleRequest } from "../../worker/serve.ts";
import { openLocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "./memory-store.ts";

const ORIGIN = "https://bci.jobs";
const PATHS = ["/snapshot.json", "/status", "/data/LICENSE.txt", "/data/roles.json", "/data/events.jsonl", "/role/some-role/", "/confirm/?t=x", "/unsubscribe/?t=x", "/api/subscribe", "/", "/anything/"];

describe("Cloudflare Web Analytics can reach every page", () => {
  test("no answer of the Worker forbids transforming the page or sets a content policy that would block the beacon", async () => {
    const clean = await openLocalDatabase("analytics-headers");
    try {
      const assets = { fetch: () => Promise.resolve(new Response("<html></html>", { headers: { "content-type": "text/html" } })) };
      for (const path of PATHS) {
        const response = await handleRequest(new Request(`${ORIGIN}${path}`), { assets, db: clean.db, store: memoryStore(), mail: null });
        expect(response.headers.get("cache-control") ?? "", path).not.toContain("no-transform");
        expect(response.headers.get("content-security-policy"), path).toBeNull();
      }
    } finally {
      await clean.dispose();
    }
  }, 60000);
});

describe("our own anonymous counters", () => {
  const BROWSER = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

  test("a counted visit adds one for its day, kind, country and kind of visitor, and nothing else is stored", async () => {
    const clean = await openLocalDatabase("analytics-counters");
    try {
      const assets = { fetch: () => Promise.resolve(new Response("<html></html>")) };
      const record = (visit: Visit): void => {
        void recordVisit(clean.db, visit, "2026-11-28");
      };
      const env = { assets, db: clean.db, store: memoryStore(), mail: null, record };
      await handleRequest(new Request(`${ORIGIN}/`, { headers: { "user-agent": BROWSER } }), env);
      await handleRequest(new Request(`${ORIGIN}/`, { headers: { "user-agent": BROWSER } }), env);
      await handleRequest(new Request(`${ORIGIN}/llms.txt`, { headers: { "user-agent": "curl/8.7.1", "cf-connecting-ip": "203.0.113.9" } }), env);
      await handleRequest(new Request(`${ORIGIN}/_astro/app.js`), env);
      await new Promise((done) => setTimeout(done, 200));
      const rows = (await clean.db.prepare("SELECT day, kind, country, client, n FROM visits ORDER BY kind").all()).results;
      expect(rows).toEqual([
        { day: "2026-11-28", kind: "home", country: "??", client: "browser", n: 2 },
        { day: "2026-11-28", kind: "llms", country: "??", client: "agent", n: 1 },
      ]);
      const columns = (await clean.db.prepare("SELECT name FROM pragma_table_info('visits') ORDER BY cid").all()).results;
      expect(columns).toEqual([{ name: "day" }, { name: "kind" }, { name: "country" }, { name: "client" }, { name: "n" }]);
      expect(JSON.stringify(rows)).not.toContain("203.0.113.9");
      expect(JSON.stringify(rows)).not.toContain("curl/8");
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("the status page shows the totals", async () => {
    const clean = await openLocalDatabase("analytics-status");
    try {
      const assets = { fetch: () => Promise.resolve(new Response("<html></html>", { status: 404 })) };
      const today = new Date().toISOString().slice(0, 10);
      await recordVisit(clean.db, { kind: "role", country: "US", client: "browser" }, today);
      await recordVisit(clean.db, { kind: "role", country: "DE", client: "crawler:googlebot" }, today);
      await recordVisit(clean.db, { kind: "home", country: "US", client: "browser" }, "2020-01-01");
      const page = await (await handleRequest(new Request(`${ORIGIN}/status`), { assets, db: clean.db, store: memoryStore(), mail: null })).text();
      expect(page).toContain("Visits, last 7 days");
      expect(page).toContain("role 2");
      expect(page).toContain("crawler:googlebot 1");
      expect(page).toContain("US 1");
      expect(page).not.toContain("home 1");
    } finally {
      await clean.dispose();
    }
  }, 60000);
});
