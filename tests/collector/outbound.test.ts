import { describe, expect, test } from "vitest";
import { outAddress, slugOfOutAddress } from "../../src/core/address.ts";
import { robotsText } from "../../src/core/files.ts";
import { withSource } from "../../worker/outbound.ts";
import { handleRequest } from "../../worker/serve.ts";
import { openLocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "./memory-store.ts";

const ORIGIN = "https://bci.jobs";
const EMPLOYER_URL = "https://example.com/openings/42?gh_jid=42#apply";

function record(slug: string, closedOn: string | null): string {
  return JSON.stringify({
    id: `id-${slug}`, slug, title: "Engineer", employer: "Acme", lab: null, places: ["Austin, TX"], remote: false, fn: "Hardware & engineering", level: "Not stated", pay: null,
    modality: "Not stated", modalityBasis: "none", listedOn: "2026-11-20", confirmedOpenAt: "2026-11-28T06:02:00Z", updatedAt: "2026-11-20T00:00:00Z", closedOn, foundAt: null,
    applyUrl: EMPLOYER_URL, description: [], drawn: false,
  });
}

describe("the Apply button goes through /out/<slug>", () => {
  test("only a role's own slug is an address here", () => {
    expect(outAddress("neural-engineer")).toBe("/out/neural-engineer");
    expect(slugOfOutAddress("/out/neural-engineer")).toBe("neural-engineer");
    expect(slugOfOutAddress("/out/")).toBeNull();
    expect(slugOfOutAddress("/out/https://example.com/")).toBeNull();
    expect(slugOfOutAddress("/out/../role/x")).toBeNull();
    expect(slugOfOutAddress("/out/a/b")).toBeNull();
  });

  test("the employer's address gets the source and nothing else changes", () => {
    expect(withSource(EMPLOYER_URL)).toBe("https://example.com/openings/42?gh_jid=42&utm_source=bci.jobs#apply");
    expect(withSource("https://example.com/o?utm_source=other")).toBe("https://example.com/o?utm_source=bci.jobs");
  });

  test("robots.txt keeps crawlers out of /out/", () => {
    expect(robotsText()).toContain("Disallow: /out/");
  });

  test("a click is a 302 to the stored address, counted once per click for that role and day, and every attempt to aim it elsewhere is ignored or refused", async () => {
    const clean = await openLocalDatabase("outbound");
    try {
      await clean.db.prepare("INSERT INTO roles (id, organisation_id, slug, listed_on, closed_on, confirmed_open_at, updated_at, record) VALUES ('a', 'acme', 'engineer-acme', '2026-11-20', NULL, '2026-11-28T06:00:00Z', '2026-11-28T06:00:00Z', ?)").bind(record("engineer-acme", null)).run();
      await clean.db.prepare("INSERT INTO roles (id, organisation_id, slug, listed_on, closed_on, confirmed_open_at, updated_at, record) VALUES ('b', 'acme', 'old-acme', '2026-11-01', '2026-11-20', '2026-11-20T06:00:00Z', '2026-11-20T06:00:00Z', ?)").bind(record("old-acme", "2026-11-20")).run();
      const env = { assets: { fetch: () => Promise.resolve(new Response("asset")) }, db: clean.db, store: memoryStore(), mail: null };
      const expected = "https://example.com/openings/42?gh_jid=42&utm_source=bci.jobs#apply";

      const click = await handleRequest(new Request(`${ORIGIN}/out/engineer-acme`), env);
      expect(click.status).toBe(302);
      expect(click.headers.get("location")).toBe(expected);
      expect(click.headers.get("cache-control")).toBe("no-store");

      for (const attempt of ["/out/engineer-acme?to=https://example.com/steal", "/out/engineer-acme?url=//example.com", "/out/engineer-acme?next=https%3A%2F%2Fexample.com", "/out/engineer-acme?utm_source=x&redirect=https://example.com"]) {
        const aimed = await handleRequest(new Request(`${ORIGIN}${attempt}`), env);
        expect(aimed.headers.get("location"), attempt).toBe(expected);
      }
      for (const refused of ["/out/https://example.com/", "/out//example.com", "/out/%2f%2fexample.com", "/out/engineer-acme/https://example.com", "/out/", "/out/unknown-role"]) {
        const answer = await handleRequest(new Request(`${ORIGIN}${refused}`), env);
        expect(answer.headers.get("location"), refused).toBeNull();
        expect(answer.status, refused).toBe(404);
      }
      expect((await handleRequest(new Request(`${ORIGIN}/out/old-acme`), env)).status).toBe(410);
      expect((await handleRequest(new Request(`${ORIGIN}/out/engineer-acme`, { method: "POST" }), env)).status).toBe(405);

      const rows = (await clean.db.prepare("SELECT slug, n FROM applies ORDER BY slug").all()).results;
      expect(rows).toEqual([{ slug: "engineer-acme", n: 5 }]);
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("the status page shows the apply totals", async () => {
    const clean = await openLocalDatabase("outbound-status");
    try {
      const today = new Date().toISOString().slice(0, 10);
      await clean.db.prepare("INSERT INTO applies (day, slug, n) VALUES (?, 'engineer-acme', 3)").bind(today).run();
      await clean.db.prepare("INSERT INTO applies (day, slug, n) VALUES ('2020-01-01', 'old-acme', 9)").run();
      const page = await (await handleRequest(new Request(`${ORIGIN}/status`), { assets: { fetch: () => Promise.resolve(new Response("x", { status: 404 })) }, db: clean.db, store: memoryStore(), mail: null })).text();
      expect(page).toContain("Apply clicks, last 7 days");
      expect(page).toContain("engineer-acme 3");
      expect(page).not.toContain("old-acme");
    } finally {
      await clean.dispose();
    }
  }, 60000);
});
