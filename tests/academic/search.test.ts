import { afterAll, beforeAll, describe, expect, test } from "vitest";
import domainsFile from "../../data/university-domains.json";
import labsFile from "../../data/labs.json";
import searchFile from "../../data/search-queries.json";
import exaFixture from "../../fixtures/academic/exa-search.json";
import { absoluteUrl } from "../../src/core/address.ts";
import { asFields, textField } from "../../src/core/door.ts";
import { parseHits, parseSearchConfig, worthReading } from "../../src/core/search.ts";
import { parseLabs } from "../../src/core/registry.ts";
import { PoliteClient, type Clock, type TransportResponse } from "../../worker/conduct.ts";
import { type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { LEADS_ORGANISATION } from "../../worker/leads.ts";
import { QUERIES_PER_RUN, SEARCHES_PER_MONTH, SEARCH, runSearch } from "../../worker/search.ts";
import { readOrganisationRoles } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

const labs = parseLabs(labsFile);
const scheme = `${absoluteUrl("/").replace(/\/$/, "").split("//")[0]}//`;
const domainOf = (name: string): string => {
  const found = domainsFile.universities.find((entry) => entry[1] === name);
  if (found?.[0] === undefined) {
    throw new Error(`the list of universities has no ${name}`);
  }
  return found[0];
};
const LEEDS = `${scheme}www.${domainOf("University of Leeds")}`;
const LAB = `${scheme}quinn-lab.labs.example`;
const SOCIAL = `${scheme}www.linkedin.com`;
const AGGREGATOR = `${scheme}www.scholarnexus.ai`;

function response(): string {
  return JSON.stringify(exaFixture).replace(/@LEEDS@/g, LEEDS).replace(/@LAB@/g, LAB).replace(/@SOCIAL@/g, SOCIAL).replace(/@AGG@/g, AGGREGATOR);
}

describe("the file of queries is data", () => {
  test("it names the search address, how many results, how far back, the queries and the hosts never read", () => {
    const config = parseSearchConfig(searchFile);
    expect(config.url.startsWith(scheme)).toBe(true);
    expect(config.queries.length).toBeGreaterThanOrEqual(10);
    expect(config.refused).toContain("linkedin.com");
    expect(SEARCH.queries).toEqual(config.queries);
  });

  test("an address that is not https, a count out of range or an empty query is refused", () => {
    expect(() => parseSearchConfig({ ...searchFile, url: `${scheme.replace("https", "http")}api.example.org/search` })).toThrow("https");
    expect(() => parseSearchConfig({ ...searchFile, numResults: 0 })).toThrow("whole number");
    expect(() => parseSearchConfig({ ...searchFile, queries: [" "] })).toThrow("non-empty");
  });
});

describe("what the search service answers", () => {
  const hits = parseHits(JSON.parse(response()));

  test("each result gives an address, a title and the day it was published", () => {
    expect(hits).toHaveLength(6);
    expect(hits[0]).toEqual({ url: `${LEEDS}/jobs/7001`, title: "Postdoctoral Researcher in Brain-Computer Interfaces", day: "2026-11-20" });
    expect(hits[4]?.day).toBeNull();
    expect(() => parseHits({ nothing: [] })).toThrow("search response.results");
    expect(() => parseHits({ results: [{ title: "x" }] })).toThrow("url");
  });

  test("a social post, an aggregator, a file that is not a page and an address that is not https are not read; a university's page and a lab's own site are", () => {
    const read = hits.filter((hit) => worthReading(hit, SEARCH.refused)).map((hit) => hit.url);
    expect(read).toEqual([`${LEEDS}/jobs/7001`, `${LAB}/join`, `${LEEDS}/news/review`]);
    expect(worthReading({ url: `${scheme.replace("https", "http")}www.example.org/x`, title: "", day: null }, [])).toBe(false);
    expect(worthReading({ url: `${scheme}jobs.linkedin.com/x`, title: "", day: null }, SEARCH.refused)).toBe(false);
    expect(worthReading({ url: `${scheme}notlinkedin.com/x`, title: "", day: null }, SEARCH.refused)).toBe(true);
  });
});

describe("a week of the scheduled search", () => {
  const DAY = "2026-12-01T06:00:00Z";
  let local: LocalDatabase;
  let db: Database;

  class Internet {
    readonly answers = new Map<string, string>();
    readonly posts: { url: string; body: unknown; authorization: string | null }[] = [];
    readonly calls: string[] = [];
    status = 200;
    private elapsed = 0;
    readonly clock: Clock = {
      now: () => this.elapsed,
      sleep: (milliseconds) => {
        this.elapsed += milliseconds;
        return Promise.resolve();
      },
    };
    client(): PoliteClient {
      return new PoliteClient(this.clock, (url, headers, init): Promise<TransportResponse> => {
        this.calls.push(url);
        if (init?.method === "POST") {
          const parsed: unknown = JSON.parse(typeof init.body === "string" ? init.body : "{}");
          this.posts.push({ url, body: parsed, authorization: headers["Authorization"] ?? null });
          return Promise.resolve({ status: this.status, header: () => null, text: () => Promise.resolve(response()) });
        }
        const body = this.answers.get(url);
        const status = url.endsWith("/robots.txt") ? 404 : body === undefined ? 404 : 200;
        return Promise.resolve({ status, header: () => null, text: () => Promise.resolve(body ?? "") });
      }, undefined, new Set([new URL(SEARCH.url).host]));
    }
  }

  function posting(): string {
    return `<html><head><title>Postdoctoral Researcher in Brain-Computer Interfaces</title><script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Postdoctoral Researcher in Brain-Computer Interfaces", description: "<p>We are recruiting a postdoctoral researcher to decode speech from an intracortical brain-computer interface. The brain-computer interface trial enrols people with paralysis. Apply by 15 January 2027.</p>", datePosted: "2026-11-20", hiringOrganization: { name: "University of Leeds" } })}</script></head><body></body></html>`;
  }

  async function leadStates(): Promise<Record<string, string>> {
    const rows = await db.prepare("SELECT link, state, reason FROM leads WHERE list = 'search'").all();
    return Object.fromEntries(rows.results.map((row) => [textField(asFields(row, "lead"), "link", "lead"), `${textField(asFields(row, "lead"), "state", "lead")}${asFields(row, "lead")["reason"] === null ? "" : `: ${textField(asFields(row, "lead"), "reason", "lead")}`}`]));
  }

  beforeAll(async () => {
    local = await openLocalDatabase("search");
    db = local.db;
  }, 60000);

  afterAll(async () => {
    await local.dispose();
  });

  test("without a key nothing is asked, and the day is told once", async () => {
    const internet = new Internet();
    expect(await runSearch({ db, client: internet.client(), labs, apiKey: null, now: DAY })).toMatchObject({ asked: 0 });
    await runSearch({ db, client: internet.client(), labs, apiKey: null, now: "2026-12-01T06:05:00Z" });
    expect(internet.calls).toEqual([]);
    expect((await listEvents(db, 50)).filter((event) => event.kind === "search.not-configured")).toHaveLength(1);
  }, 60000);

  test("three queries are asked in a run with the key in the header, and what they find is read: a university's posting is listed, a lab site that names no institution and a page that does not offer a position are not", async () => {
    const internet = new Internet();
    internet.answers.set(`${LEEDS}/jobs/7001`, posting());
    internet.answers.set(`${LAB}/join`, "<html><head><title>Join the Quinn lab</title></head><body><p>We are hiring a brain-computer interface postdoc: brain-computer interface, brain-computer interface.</p></body></html>");
    internet.answers.set(`${LEEDS}/news/review`, "<html><head><title>A review</title></head><body><p>A review of brain-computer interface speech decoding: brain-computer interface, brain-computer interface, intracortical.</p></body></html>");
    const report = await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: "2026-12-02T06:00:00Z" });
    expect(report).toMatchObject({ asked: QUERIES_PER_RUN, hits: 3 * QUERIES_PER_RUN, created: 3, listed: 1 });
    expect(internet.posts).toHaveLength(QUERIES_PER_RUN);
    expect(internet.posts[0]).toMatchObject({ url: SEARCH.url, authorization: "Bearer test-key", body: { query: SEARCH.queries[0], numResults: SEARCH.numResults, startPublishedDate: "2026-08-24T06:00:00.000Z", contents: { highlights: true } } });
    const states = await leadStates();
    expect(states[`${LEEDS}/jobs/7001`]).toBe("listed");
    expect(states[`${LAB}/join`]).toBe("rejected: the page names no institution");
    expect(states[`${LEEDS}/news/review`]).toBe("rejected: the page states no opening");
    expect(Object.keys(states)).toHaveLength(3);
    const dated = await db.prepare("SELECT posted_on FROM leads WHERE link = ?").bind(`${LEEDS}/news/review`).first();
    expect(asFields(dated, "lead")["posted_on"]).toBeNull();
    const roles = await readOrganisationRoles(db, LEADS_ORGANISATION);
    expect(roles.find((stored) => stored.role.applyUrl === `${LEEDS}/jobs/7001`)?.role).toMatchObject({ employer: "University of Leeds", kind: "academic", position: "Postdoc", deadline: "2027-01-15", listedOn: "2026-11-20" });
  }, 60000);

  test("the same queries are not asked again for a week, the next three are asked in the next run, and a page found again is not a second lead", async () => {
    const internet = new Internet();
    expect(await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: "2026-12-03T06:00:00Z" })).toMatchObject({ asked: QUERIES_PER_RUN, created: 0 });
    expect(internet.posts.map((post) => asFields(post.body, "body")["query"])).toEqual(SEARCH.queries.slice(QUERIES_PER_RUN, 2 * QUERIES_PER_RUN));
    for (const day of ["2026-12-04", "2026-12-05"]) {
      await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: `${day}T06:00:00Z` });
    }
    const quiet = new Internet();
    expect(await runSearch({ db, client: quiet.client(), labs, apiKey: "test-key", now: "2026-12-06T06:00:00Z" })).toMatchObject({ asked: 0 });
    expect(quiet.calls).toEqual([]);
    expect(await runSearch({ db, client: quiet.client(), labs, apiKey: "test-key", now: "2026-12-09T06:00:00Z" })).toMatchObject({ asked: QUERIES_PER_RUN });
    expect(Object.keys(await leadStates())).toHaveLength(3);
  }, 60000);

  test("when the service refuses, the query is recorded as failed and nothing is made of it", async () => {
    const internet = new Internet();
    internet.status = 429;
    const before = Object.keys(await leadStates()).length;
    expect(await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: "2026-12-20T06:00:00Z" })).toMatchObject({ asked: 1, hits: 0, created: 0 });
    expect(internet.posts).toHaveLength(1);
    expect(Object.keys(await leadStates()).length).toBe(before);
    expect((await listEvents(db, 200)).some((event) => event.kind === "search.failed")).toBe(true);
    const status = await db.prepare("SELECT status FROM sources WHERE organisation_id = 'search-0'").first();
    expect(textField(asFields(status, "source"), "status", "source")).toBe("failed");
  }, 60000);

  test("past the month's limit nothing is asked and the day is told once; the next month asks again", async () => {
    await db
      .prepare("WITH RECURSIVE spent(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM spent WHERE n < ?) INSERT INTO events (at, kind, role_id, detail) SELECT '2027-03-01T05:00:00Z', 'search.asked', NULL, '{}' FROM spent")
      .bind(SEARCHES_PER_MONTH - 1)
      .run();
    const internet = new Internet();
    expect(await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: "2027-03-02T06:00:00Z" })).toMatchObject({ asked: 1 });
    expect(await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: "2027-03-02T06:05:00Z" })).toMatchObject({ asked: 0 });
    await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: "2027-03-02T06:10:00Z" });
    expect(internet.posts).toHaveLength(1);
    expect((await listEvents(db, 5000)).filter((event) => event.kind === "search.capped")).toHaveLength(1);
    expect(await runSearch({ db, client: internet.client(), labs, apiKey: "test-key", now: "2027-04-02T06:00:00Z" })).toMatchObject({ asked: QUERIES_PER_RUN });
  }, 60000);
});
