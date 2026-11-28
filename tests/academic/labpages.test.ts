import { afterAll, beforeAll, describe, expect, test } from "vitest";
import labPagesFile from "../../data/lab-pages.json";
import labsFile from "../../data/labs.json";
import { absoluteUrl } from "../../src/core/address.ts";
import { asFields, textField } from "../../src/core/door.ts";
import { parseLabPages, type LabPage } from "../../src/core/lab-pages.ts";
import { parseLabs } from "../../src/core/registry.ts";
import { PoliteClient, type Clock, type TransportResponse } from "../../worker/conduct.ts";
import { integerField, type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { addLabPage, runLabPages, PAGES_PER_RUN } from "../../worker/labpages.ts";
import { LEADS_ORGANISATION } from "../../worker/leads.ts";
import { readOrganisationRoles } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

const labs = parseLabs(labsFile);
const origin = (host: string): string => `${absoluteUrl("/").replace(/\/$/, "").split("//")[0]}//${host}`;
const OPEN = origin("chang.labs.example");
const QUIET = origin("quiet.labs.example");
const SHUT = origin("shut.labs.example");
const GONE = origin("gone.labs.example");

function pagesOf(...urls: readonly string[]): readonly LabPage[] {
  return urls.map((url) => ({ url: `${url}/positions`, lab: "Quinn Lab", institution: "University of Leeds" }));
}

function pageHtml(body: string, decoration = ""): string {
  return `<html><head><title>Opportunities - Quinn Lab</title><style>.a{color:red}</style><script>var ticker = ${JSON.stringify(decoration)};</script></head><body><nav>Home People Papers</nav><main>${body}</main></body></html>`;
}

const HIRING = "<h1>Join us</h1><p>We are hiring a postdoctoral researcher to build an intracortical brain-computer interface for speech. Our brain-computer interface trials enrol people with paralysis, and the brain-computer interface decoder is the heart of the project. Send your CV to apply.</p>";
const PEOPLE = "<h1>People</h1><p>The lab studies the neural basis of speech, decoding brain activity with brain-computer interface methods.</p>";
const CLOSED = "<h1>Join us</h1><p>We have no open positions at the moment. To apply to join the lab later, read our brain-computer interface papers: brain-computer interface, brain-computer interface.</p>";
const NOT_BCI = "<h1>Join us</h1><p>We are hiring a technician to look after the greenhouse and the compost.</p>";

describe("the file of lab pages is data", () => {
  test("every page is an https address, once, with a lab and an institution where they are known", () => {
    const pages = parseLabPages(labPagesFile);
    expect(pages.length).toBeGreaterThanOrEqual(14);
    expect(new Set(pages.map((page) => page.url)).size).toBe(pages.length);
    expect(pages.every((page) => page.institution !== null)).toBe(true);
  });

  test("an address that is not https, a page that appears twice and a page without an address are refused", () => {
    const good = { url: `${OPEN}/x`, lab: null, institution: null };
    expect(() => parseLabPages({ pages: [{ ...good, url: `${OPEN.replace("https", "http")}/x` }] })).toThrow("https");
    expect(() => parseLabPages({ pages: [good, good] })).toThrow("appears twice");
    expect(() => parseLabPages({ pages: [{ lab: null, institution: null }] })).toThrow("url");
  });
});

describe("a week of the collector over lab pages", () => {
  let local: LocalDatabase;
  let db: Database;

  class Internet {
    readonly answers = new Map<string, string>();
    readonly statuses = new Map<string, number>();
    readonly calls: string[] = [];
    private elapsed = 0;
    readonly clock: Clock = {
      now: () => this.elapsed,
      sleep: (milliseconds) => {
        this.elapsed += milliseconds;
        return Promise.resolve();
      },
    };
    client(): PoliteClient {
      return new PoliteClient(this.clock, (url): Promise<TransportResponse> => {
        this.calls.push(url);
        const body = this.answers.get(url);
        const status = url.endsWith("/robots.txt") ? 404 : (this.statuses.get(url) ?? (body === undefined ? 404 : 200));
        return Promise.resolve({ status, header: () => null, text: () => Promise.resolve(body ?? "") });
      });
    }
    readsOf(url: string): number {
      return this.calls.filter((call) => call === url).length;
    }
  }

  async function run(internet: Internet, now: string, pages: readonly LabPage[]) {
    return runLabPages({ db, client: internet.client(), labs, now, pages });
  }

  async function row(url: string): Promise<Record<string, unknown>> {
    return asFields(await db.prepare("SELECT status, attempts, text_hash, checked_at, changed_at FROM lab_pages WHERE url = ?").bind(url).first(), "lab page");
  }

  async function leadState(url: string): Promise<string | null> {
    const found = await db.prepare("SELECT state FROM leads WHERE link = ?").bind(url).first();
    return found === null ? null : textField(asFields(found, "lead"), "state", "lead");
  }

  beforeAll(async () => {
    local = await openLocalDatabase("labpages");
    db = local.db;
  }, 60000);

  afterAll(async () => {
    await local.dispose();
  });

  test("a page read for the first time is remembered, and one that says it hires for a brain interface is listed as an opening of its lab with its page as the address", async () => {
    const internet = new Internet();
    const [open, quiet] = pagesOf(OPEN, QUIET);
    internet.answers.set(open?.url ?? "", pageHtml(HIRING));
    internet.answers.set(quiet?.url ?? "", pageHtml(NOT_BCI));
    const report = await run(internet, "2026-11-28T06:00:00Z", [open ?? { url: "", lab: null, institution: null }, quiet ?? { url: "", lab: null, institution: null }]);
    expect(report).toMatchObject({ read: 2, changed: 2, leads: 1, listed: 1 });
    expect(await leadState(open?.url ?? "")).toBe("listed");
    expect(await leadState(quiet?.url ?? "")).toBeNull();
    const roles = await readOrganisationRoles(db, LEADS_ORGANISATION);
    expect(roles).toHaveLength(1);
    expect(roles[0]?.role).toMatchObject({ kind: "academic", employer: "University of Leeds", lab: "Quinn Lab", title: "Open positions: Quinn Lab", applyUrl: open?.url });
    expect(typeof (await row(open?.url ?? ""))["text_hash"]).toBe("string");
  }, 60000);

  test("the page is not read again for a week, and read again after it; a page that has not changed in its words adds no lead, however its scripts and styles move", async () => {
    const internet = new Internet();
    const [open] = pagesOf(OPEN);
    internet.answers.set(open?.url ?? "", pageHtml(HIRING, "a ticker that moves every visit"));
    const pages = [open ?? { url: "", lab: null, institution: null }];
    expect(await run(internet, "2026-12-01T06:00:00Z", pages)).toMatchObject({ read: 0 });
    expect(internet.calls).toEqual([]);
    expect(await run(internet, "2026-12-05T06:00:00Z", pages)).toMatchObject({ read: 1, changed: 0, leads: 0 });
    expect(internet.readsOf(open?.url ?? "")).toBe(1);
    expect((await readOrganisationRoles(db, LEADS_ORGANISATION)).filter((stored) => stored.role.closedOn === null)).toHaveLength(1);
  }, 60000);

  test("a changed page that still says the same is listed again as the same role, with the same address on the site", async () => {
    const internet = new Internet();
    const [open] = pagesOf(OPEN);
    internet.answers.set(open?.url ?? "", pageHtml(`${HIRING}<p>Update: two places this year.</p>`));
    const before = (await readOrganisationRoles(db, LEADS_ORGANISATION))[0]?.role;
    expect(await run(internet, "2026-12-12T06:00:00Z", [open ?? { url: "", lab: null, institution: null }])).toMatchObject({ changed: 1, leads: 1, listed: 1 });
    const after = await readOrganisationRoles(db, LEADS_ORGANISATION);
    expect(after).toHaveLength(1);
    expect(after[0]?.role.slug).toBe(before?.slug);
    expect(after[0]?.role.id).toBe(before?.id);
    expect(internet.readsOf(open?.url ?? "")).toBe(2);
  }, 60000);

  test("a page that changes and no longer hires for a brain interface is rejected and the role it gave is closed", async () => {
    const internet = new Internet();
    const [open] = pagesOf(OPEN);
    internet.answers.set(open?.url ?? "", pageHtml(PEOPLE));
    const report = await run(internet, "2026-12-20T06:00:00Z", [open ?? { url: "", lab: null, institution: null }]);
    expect(report).toMatchObject({ changed: 1, leads: 1, listed: 0 });
    expect(await leadState(open?.url ?? "")).toBe("rejected");
    expect((await readOrganisationRoles(db, LEADS_ORGANISATION)).every((stored) => stored.role.closedOn === "2026-12-20")).toBe(true);
  }, 60000);

  test("a page that talks of a brain interface and says it has no opening is not listed", async () => {
    const internet = new Internet();
    const [open] = pagesOf(OPEN);
    internet.answers.set(open?.url ?? "", pageHtml(CLOSED));
    expect(await run(internet, "2026-12-27T06:00:00Z", [open ?? { url: "", lab: null, institution: null }])).toMatchObject({ changed: 1, leads: 1, listed: 0 });
    const reason = await db.prepare("SELECT reason FROM leads WHERE link = ?").bind(open?.url ?? "").first();
    expect(textField(asFields(reason, "lead"), "reason", "lead")).toBe("the page states no opening");
  }, 60000);

  test("a page that changes in words that are not about a brain interface adds no lead", async () => {
    const internet = new Internet();
    const [quiet] = pagesOf(QUIET);
    internet.answers.set(quiet?.url ?? "", pageHtml(`${NOT_BCI}<p>Also: the barn.</p>`));
    expect(await run(internet, "2026-12-20T06:00:00Z", [quiet ?? { url: "", lab: null, institution: null }])).toMatchObject({ read: 1, changed: 1, leads: 0 });
    expect(await leadState(quiet?.url ?? "")).toBeNull();
    expect((await listEvents(db, 200)).some((event) => event.kind === "labpage.changed")).toBe(true);
  }, 60000);

  test("when the host says stop the page is recorded as failed after three weeks of trying, and tried again only after a month; a page that is gone three times is left alone", async () => {
    const internet = new Internet();
    const [shut] = pagesOf(SHUT);
    const [gone] = pagesOf(GONE);
    internet.statuses.set(shut?.url ?? "", 429);
    const pages = [shut ?? { url: "", lab: null, institution: null }, gone ?? { url: "", lab: null, institution: null }];
    await run(internet, "2026-12-21T06:00:00Z", pages);
    await run(internet, "2026-12-29T06:00:00Z", pages);
    await run(internet, "2027-01-06T06:00:00Z", pages);
    expect(await row(shut?.url ?? "")).toMatchObject({ status: "failed", attempts: 3 });
    expect(await row(gone?.url ?? "")).toMatchObject({ status: "gone", attempts: 3 });
    const calls = internet.calls.length;
    await run(internet, "2027-01-20T06:00:00Z", pages);
    expect(internet.calls.length).toBe(calls);
    await run(internet, "2027-02-05T06:00:00Z", pages);
    expect(internet.readsOf(shut?.url ?? "")).toBe(4);
    expect(internet.readsOf(gone?.url ?? "")).toBe(3);
    expect((await listEvents(db, 300)).some((event) => event.kind === "labpage.unreadable")).toBe(true);
  }, 60000);

  test("a page that gave a role and is then gone three weeks running closes its role", async () => {
    const internet = new Internet();
    const [vanishing] = pagesOf(origin("vanishing.labs.example"));
    const pages = [vanishing ?? { url: "", lab: null, institution: null }];
    internet.answers.set(vanishing?.url ?? "", pageHtml(HIRING));
    await run(internet, "2027-02-10T06:00:00Z", pages);
    expect(await leadState(vanishing?.url ?? "")).toBe("listed");
    const listed = (await readOrganisationRoles(db, LEADS_ORGANISATION)).find((stored) => stored.role.applyUrl === vanishing?.url);
    expect(listed?.role.closedOn).toBeNull();
    internet.answers.delete(vanishing?.url ?? "");
    await run(internet, "2027-02-18T06:00:00Z", pages);
    await run(internet, "2027-02-26T06:00:00Z", pages);
    expect((await readOrganisationRoles(db, LEADS_ORGANISATION)).find((stored) => stored.role.applyUrl === vanishing?.url)?.role.closedOn).toBeNull();
    await run(internet, "2027-03-06T06:00:00Z", pages);
    expect((await readOrganisationRoles(db, LEADS_ORGANISATION)).find((stored) => stored.role.applyUrl === vanishing?.url)?.role.closedOn).toBe("2027-03-06");
    expect(await leadState(vanishing?.url ?? "")).toBe("rejected");
  }, 60000);

  test("a page that is a posting itself is listed without saying it is hiring, and the same words on a lab's page are not enough", async () => {
    const internet = new Internet();
    const posted = { url: `${origin("posting.labs.example")}/job/1`, lab: null, institution: "University of Leeds" };
    const labPage = { url: `${origin("labpage.labs.example")}/job/1`, lab: "Quinn Lab", institution: "University of Leeds" };
    const text = "<p>Decoding speech for a brain-computer interface; a brain-computer interface for people with paralysis; intracortical brain-computer interface arrays.</p>";
    internet.answers.set(posted.url, `<html><head><title>Postdoctoral Researcher in Brain-Computer Interfaces</title></head><body>${text}</body></html>`);
    internet.answers.set(labPage.url, `<html><head><title>Postdoctoral Researcher in Brain-Computer Interfaces</title></head><body>${text}</body></html>`);
    const marked = { url: `${origin("marked.labs.example")}/job/2`, lab: "Quinn Lab", institution: "University of Leeds" };
    internet.answers.set(marked.url, `<html><head><title>Associate II</title><script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Associate II", description: text, datePosted: "2027-03-30", hiringOrganization: { name: "University of Leeds" } })}</script></head><body></body></html>`);
    await run(internet, "2027-04-01T06:00:00Z", [posted, labPage, marked]);
    expect(await leadState(posted.url)).toBe("listed");
    expect(await leadState(labPage.url)).toBe("rejected");
    expect(await leadState(marked.url)).toBe("listed");
  }, 60000);

  test("the role shows the page's own words in their headings and paragraphs, without its menu, header and footer", async () => {
    const internet = new Internet();
    const [shown] = pagesOf(origin("shown.labs.example"));
    const page = `<html><head><title>Lab</title></head><body><header>Skip to main content</header><nav><ul><li>Home</li><li>News</li></ul></nav><main><h1>Join the lab</h1><p>We are hiring a postdoctoral researcher for an intracortical brain-computer interface; brain-computer interface; brain-computer interface.</p><h2>Who we are looking for</h2><ul><li>A PhD in engineering</li></ul></main><footer>Copyright holder, report abuse</footer></body></html>`;
    internet.answers.set(shown?.url ?? "", page);
    await run(internet, "2027-05-01T06:00:00Z", [shown ?? { url: "", lab: null, institution: null }]);
    const role = (await readOrganisationRoles(db, LEADS_ORGANISATION)).find((stored) => stored.role.applyUrl === shown?.url)?.role;
    expect(role?.description.map((block) => block.kind)).toEqual(["heading", "paragraph", "heading", "list"]);
    const text = JSON.stringify(role?.description);
    expect(text).toContain("Who we are looking for");
    expect(text).not.toContain("Skip to main");
    expect(text).not.toContain("News");
    expect(text).not.toContain("report abuse");
  }, 60000);

  test("no more than twenty pages are read in a run, the oldest first, and the rest wait for the next", async () => {
    const internet = new Internet();
    const many = Array.from({ length: 25 }, (_, index) => ({ url: `${origin(`lab${index}.many.example`)}/jobs`, lab: null, institution: "University of Leeds" }));
    for (const page of many) {
      internet.answers.set(page.url, pageHtml(NOT_BCI));
    }
    expect(await run(internet, "2027-03-01T06:00:00Z", many)).toMatchObject({ read: PAGES_PER_RUN });
    expect(await run(internet, "2027-03-01T06:05:00Z", many)).toMatchObject({ read: 5 });
    expect(await run(internet, "2027-03-01T06:10:00Z", many)).toMatchObject({ read: 0 });
  }, 60000);

  test("a page taken out of the file stops being watched, and a page added by another way is kept", async () => {
    const internet = new Internet();
    const [open, quiet] = pagesOf(OPEN, QUIET);
    await addLabPage(db, { url: `${origin("found.labs.example")}/x`, lab: null, institution: null }, "search", "2027-03-02T06:00:00Z");
    await run(internet, "2027-03-02T06:00:00Z", [open ?? { url: "", lab: null, institution: null }]);
    const held = await db.prepare("SELECT url FROM lab_pages WHERE url IN (?, ?, ?)").bind(open?.url ?? "", quiet?.url ?? "", `${origin("found.labs.example")}/x`).all();
    expect(held.results.map((entry) => textField(asFields(entry, "page"), "url", "page")).sort()).toEqual([open?.url, `${origin("found.labs.example")}/x`].sort());
    const count = await db.prepare("SELECT COUNT(*) AS n FROM lab_pages WHERE source = 'seed'").first();
    expect(integerField(asFields(count, "count"), "n", "count")).toBe(1);
  }, 60000);
});
