import { afterAll, beforeAll, describe, expect, test } from "vitest";
import domainsFile from "../../data/university-domains.json";
import labsFile from "../../data/labs.json";
import leadListsFile from "../../data/lead-lists.json";
import atPostdoc from "../../fixtures/academic/jsonld-academictransfer-postdoc.json";
import month from "../../fixtures/academic/leads-comp-neuro-month.json";
import eegIndex from "../../fixtures/academic/leads-eeglablist-index.json";
import eegMessages from "../../fixtures/academic/leads-eeglablist-messages.json";
import { absoluteUrl } from "../../src/core/address.ts";
import { asFields, textField } from "../../src/core/door.ts";
import { parseDomains } from "../../src/core/lab-post.ts";
import { chooseLink, hyperkittyDay, leadWords, linksOf, offersPosition, parseHyperkittyMonth, parseLeadLists, parsePipermailIndex, parsePipermailMessage, pipermailDay } from "../../src/core/leads.ts";
import { parseLabs } from "../../src/core/registry.ts";
import { PoliteClient, type Clock, type TransportResponse } from "../../worker/conduct.ts";
import { integerField, type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { collect } from "../../worker/collect.ts";
import { LEADS_ORGANISATION, endLeadRoles, leadRole, runLeads } from "../../worker/leads.ts";
import { applyPlan, readOrganisationRoles } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "../collector/memory-store.ts";

const lists = parseLeadLists(leadListsFile);
const domains = parseDomains(domainsFile);
const labs = parseLabs(labsFile);
const compNeuro = lists.find((list) => list.id === "comp-neuro");
const eeglablist = lists.find((list) => list.id === "eeglablist");

function named<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("a list the test needs is missing");
  }
  return value;
}

function domainOf(name: string): string {
  const found = domainsFile.universities.find((entry) => entry[1] === name);
  if (found?.[0] === undefined) {
    throw new Error(`the list of universities has no ${name}`);
  }
  return found[0];
}

const origin = (host: string): string => `${absoluteUrl("/").replace(/\/$/, "").split("//")[0]}//${host}`;
const HOME = domainOf("University of Leeds");

describe("the two kinds of list archive, as they really were", () => {
  const items = parseHyperkittyMonth(month.body);

  test("a HyperKitty month page gives each thread its number, title, day and the opening text of the post", () => {
    expect(items).toHaveLength(8);
    const radboud = items.find((item) => item.key === "UTM5CTSIEGVOFER7VAPPWK4HFL32OXED");
    expect(radboud).toMatchObject({ title: "Postdoc Position at Radboud University (Nijmegen) in NeuroAI: Biologically Grounded Neural Networks for Cognition", day: "2026-10-29" });
    expect(radboud?.body).toContain("brain implants");
    expect(radboud?.address).toContain("/thread/UTM5CTSIEGVOFER7VAPPWK4HFL32OXED/");
    expect(hyperkittyDay("Nov. 27, 2026, 9:02 p.m.")).toBe("2026-11-27");
    expect(hyperkittyDay("Sept. 3, 2026, 8:37 a.m.")).toBe("2026-09-03");
    expect(hyperkittyDay("whenever")).toBeNull();
  });

  test("a Pipermail year index gives each message its number and subject, and a message gives its day and text", () => {
    const entries = parsePipermailIndex(eegIndex.body);
    expect(entries.map((entry) => entry.key)).toEqual(expect.arrayContaining(["019195", "019112", "019029", "019190", "019203", "019202"]));
    const sussex = parsePipermailMessage(named(eegMessages.find((message) => message.url.endsWith("019195.html"))).body);
    expect(sussex).toMatchObject({ title: "Postdoc position at University of Sussex, Brighton, UK", day: "2026-10-28" });
    expect(sussex.body).toContain("Sussex");
    expect(pipermailDay("Tue Nov 10 10:53:13 PST 2026")).toBe("2026-11-10");
  });

  test("a post that offers a position is told from an event, and the words of a brain interface from the other words of neuroscience", () => {
    const byTitle = (part: string) => named(items.find((item) => item.title.includes(part)));
    const offers = (part: string): boolean => offersPosition(byTitle(part).title, byTitle(part).body ?? "");
    expect([offers("Prague"), offers("Technion"), offers("Radboud"), offers("Seeing and Acting"), offers("Friston"), offers("VVTNS"), offers("Bernstein")]).toEqual([true, true, true, false, false, false, false]);
    expect(offersPosition("Workshop for postdoc and PhD researchers", "")).toBe(false);
    expect(leadWords(`${byTitle("Prague").title} ${byTitle("Prague").body ?? ""}`)).toBeGreaterThan(0);
    expect(leadWords(`${byTitle("Technion").title} ${byTitle("Technion").body ?? ""}`)).toBeGreaterThan(2);
    expect(leadWords(`${byTitle("microglia").title} ${byTitle("microglia").body ?? ""}`)).toBe(0);
  });

  test("the link of a post is the first one that is not the list's own and is at a university or an applicant system, and a shortened or unknown one is refused", () => {
    const technion = named(items.find((item) => item.title.includes("Technion")));
    const radboud = named(items.find((item) => item.title.includes("Radboud")));
    expect(chooseLink(domains, linksOf(radboud.body ?? ""), ["lists.cnsorg.org"])).toEqual({ kind: "allowed", link: `${origin("www.academictransfer.com")}/en/jobs/365079` });
    expect(chooseLink(domains, linksOf(technion.body ?? ""), ["lists.cnsorg.org"])).toMatchObject({ kind: "refused", host: "technionneuroailab.com" });
    expect(chooseLink(domains, [], [])).toEqual({ kind: "none" });
    expect(chooseLink(domains, [`${origin("bit.ly")}/abc`, `${origin(`www.${HOME}`)}/jobs/1`], [])).toEqual({ kind: "allowed", link: `${origin(`www.${HOME}`)}/jobs/1` });
    expect(chooseLink(domains, [`${origin("lists.cnsorg.org")}/thread/1`], ["lists.cnsorg.org"])).toEqual({ kind: "none" });
  });

  test("a link wrapped by a mail security service is read as the link it holds, and a plain http one is not a link", () => {
    const vanderbilt = parsePipermailMessage(named(eegMessages.find((message) => message.url.endsWith("019203.html"))).body);
    const links = linksOf(vanderbilt.body);
    expect(links).toContain(`${origin("apply.interfolio.com")}/196229`);
    expect(links.some((link) => link.includes("urldefense"))).toBe(false);
    expect(chooseLink(domains, links, ["sccn.ucsd.edu"])).toMatchObject({ kind: "allowed" });
    expect(linksOf("see http://x.example/a and https://example.com/b.")).toEqual(["https://example.com/b"]);
  });

  test("a list file with an address that is not https, or a list that appears twice, is refused", () => {
    const first = lists[0];
    expect(() => parseLeadLists({ lists: [{ ...first, url: "http://example.com/x" }] })).toThrow("https");
    expect(() => parseLeadLists({ lists: [first, first] })).toThrow("appears twice");
    expect(() => parseLeadLists({ lists: [{ ...first, kind: "rss" }] })).toThrow("hyperkitty");
  });
});

describe("a day of the collector over the lists", () => {
  const DAY = "2026-10-30T06:00:00Z";
  let local: LocalDatabase;
  let db: Database;

  class Internet {
    readonly answers = new Map<string, string>();
    readonly calls: string[] = [];
    readonly broken = new Set<string>();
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
        const status = url.endsWith("/robots.txt") ? 404 : this.broken.has(url) ? 500 : body === undefined ? 404 : 200;
        return Promise.resolve({ status, header: () => null, text: () => Promise.resolve(body ?? "") });
      });
    }
  }

  function monthAddress(now: string): string {
    return named(compNeuro).url.replace("{year}", now.slice(0, 4)).replace("{month}", String(Number(now.slice(5, 7))));
  }

  function pageWithPosting(title: string, employer: string, text: string): string {
    return `<html><head><title>${title}</title><script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title, description: `<p>${text}</p>`, datePosted: "2026-10-25", validThrough: "2026-12-15", hiringOrganization: { name: employer } })}</script></head><body></body></html>`;
  }

  async function states(): Promise<Record<string, string>> {
    const rows = await db.prepare("SELECT id, state FROM leads").all();
    return Object.fromEntries(rows.results.map((row) => [textField(asFields(row, "lead"), "id", "lead"), textField(asFields(row, "lead"), "state", "lead")]));
  }

  async function run(internet: Internet, now: string) {
    return runLeads({ db, client: internet.client(), labs, now });
  }

  beforeAll(async () => {
    local = await openLocalDatabase("leads");
    db = local.db;
  }, 60000);

  afterAll(async () => {
    await local.dispose();
  });

  test("the three posts that offer a brain interface position become leads, and the five that do not are remembered and not read further", async () => {
    const internet = new Internet();
    internet.answers.set(monthAddress(DAY), month.body);
    internet.answers.set(`${origin("www.academictransfer.com")}/en/jobs/365079`, atPostdoc.body);
    const report = await run(internet, DAY);
    expect(report).toMatchObject({ read: 2, created: 8 });
    const found = await states();
    const compNeuroStates = Object.entries(found).filter(([id]) => id.startsWith("comp-neuro:"));
    expect(compNeuroStates).toHaveLength(8);
    expect(compNeuroStates.filter(([, state]) => state === "skipped")).toHaveLength(5);
    expect(found["comp-neuro:27PL36WSRMJNCP6HFXPOPTG2EMBTMZHU"]).toBe("no-link");
    expect(found["comp-neuro:RAY25BFDQLQI5HEI27CUSCJL5XNS7PNT"]).toBe("link-refused");
    expect(found["comp-neuro:UTM5CTSIEGVOFER7VAPPWK4HFL32OXED"]).toBe("rejected");
    const reason = await db.prepare("SELECT reason FROM leads WHERE id = ?").bind("comp-neuro:UTM5CTSIEGVOFER7VAPPWK4HFL32OXED").first();
    expect(textField(asFields(reason, "lead"), "reason", "lead")).toContain("admission rule");
    expect(internet.calls.filter((url) => url.includes("academictransfer"))).toHaveLength(2);
  }, 60000);

  test("a Pipermail list is read through its messages: only those whose subject offers a position are opened, and none of the six that are not about a brain interface is a lead worth a page", async () => {
    const internet = new Internet();
    const base = named(eeglablist).indexBase.replace("{year}", "2026");
    internet.answers.set(named(eeglablist).url.replace("{year}", "2026"), eegIndex.body);
    for (const message of eegMessages) {
      internet.answers.set(`${base}${message.url.split("/").at(-1) ?? ""}`, message.body);
    }
    await run(internet, "2026-10-31T06:00:00Z");
    const found = Object.entries(await states()).filter(([id]) => id.startsWith("eeglablist:"));
    expect(found).toHaveLength(6);
    expect(found.every(([, state]) => state === "skipped")).toBe(true);
    expect(internet.calls.filter((url) => url.startsWith(base) && url.endsWith(".html") && !url.endsWith("date.html"))).toHaveLength(6);
  }, 60000);

  test("the same lists are not read again the same day, and a post already seen is not made a lead twice", async () => {
    const internet = new Internet();
    internet.answers.set(monthAddress(DAY), month.body);
    expect(await run(internet, "2026-10-31T12:00:00Z")).toMatchObject({ read: 0, created: 0 });
    expect(internet.calls).toEqual([]);
    expect(await run(internet, "2026-11-01T06:30:00Z")).toMatchObject({ read: 2, created: 0 });
    expect(Object.keys(await states()).filter((id) => id.startsWith("comp-neuro:"))).toHaveLength(8);
  }, 60000);

  test("a post whose link is a university page that says it is a brain interface role is listed as that university's academic role, with the post's day, and ends with its closing date", async () => {
    const internet = new Internet();
    const link = `${origin(`www.${HOME}`)}/jobs/4711`;
    const block = `<div class="thread"><a name="X1" href="/hyperkitty/list/comp-neuro%40lists.cnsorg.org/thread/QQQQ1111/" class="thread-title">Postdoc in brain-computer interfaces at Leeds</a><span class="sender-name">by A Person</span><span class="thread-date d-none" title="Nov. 2, 2026, 9:02 p.m."></span><span class="expander collapsed" style="color: #999">We are hiring a postdoc to decode speech from a brain-computer interface. Details: &lt;a href="${link}"&gt;${link}&lt;/a&gt;</span></div>`;
    internet.answers.set(monthAddress("2026-11-03T06:00:00Z"), `<html><body>${block}</body></html>`);
    internet.answers.set(link, pageWithPosting("Postdoctoral Researcher in Brain-Computer Interfaces", "University of Leeds", "Decode speech with an intracortical brain-computer interface. Brain-computer interface experience is needed. A BCI project in people with paralysis."));
    expect(await run(internet, "2026-11-03T06:00:00Z")).toMatchObject({ listed: 1 });
    expect(internet.calls).toContain(monthAddress("2026-10-15T06:00:00Z"));
    const roles = await readOrganisationRoles(db, LEADS_ORGANISATION);
    expect(roles).toHaveLength(1);
    expect(roles[0]?.role).toMatchObject({ employer: "University of Leeds", kind: "academic", position: "Postdoc", applyUrl: link, listedOn: "2026-11-02", deadline: "2026-12-15", title: "Postdoctoral Researcher in Brain-Computer Interfaces" });
    expect((await listEvents(db, 100)).some((event) => event.kind === "lead.listed")).toBe(true);
    expect(await endLeadRoles(db, "2026-12-10T06:00:00Z")).toBe(0);
    expect(await endLeadRoles(db, "2026-12-16T06:00:00Z")).toBe(1);
    expect((await readOrganisationRoles(db, LEADS_ORGANISATION))[0]?.role.closedOn).toBe("2026-12-16");
  }, 60000);

  test("a page that cannot be read is tried three times and then given up, and a page that is gone is rejected", async () => {
    const internet = new Internet();
    const dead = `${origin(`www.${HOME}`)}/jobs/dead`;
    const flaky = `${origin(`www.${HOME}`)}/jobs/flaky`;
    const block = (id: string, title: string, link: string): string => `<div class="thread"><a name="${id}" href="/hyperkitty/list/comp-neuro%40lists.cnsorg.org/thread/${id}/" class="thread-title">${title}</a><span class="thread-date d-none" title="Nov. 5, 2026, 9:02 p.m."></span><span class="expander collapsed" style="color: #999">We are hiring: a brain-computer interface postdoc. ${link}</span></div>`;
    internet.answers.set(monthAddress("2026-11-06T06:00:00Z"), `<html><body>${block("DEAD1111", "Postdoc BCI gone", dead)}${block("FLAKY222", "Postdoc BCI flaky", flaky)}</body></html>`);
    internet.broken.add(flaky);
    await run(internet, "2026-11-06T06:00:00Z");
    expect((await states())["comp-neuro:DEAD1111"]).toBe("rejected");
    expect((await states())["comp-neuro:FLAKY222"]).toBe("link");
    await run(internet, "2026-11-07T06:00:00Z");
    expect((await states())["comp-neuro:FLAKY222"]).toBe("link");
    await run(internet, "2026-11-08T06:00:00Z");
    expect((await states())["comp-neuro:FLAKY222"]).toBe("failed");
  }, 60000);

  test("a post dated after today is not believed, and a list that cannot be read is recorded as failed and says so", async () => {
    const internet = new Internet();
    const link = `${origin(`www.${HOME}`)}/jobs/future`;
    const block = `<div class="thread"><a name="F1" href="/hyperkitty/list/comp-neuro%40lists.cnsorg.org/thread/FUTURE11/" class="thread-title">Postdoc BCI future</a><span class="thread-date d-none" title="Dec. 25, 2026, 9:02 p.m."></span><span class="expander collapsed" style="color: #999">We are hiring a brain-computer interface postdoc. ${link}</span></div>`;
    internet.answers.set(monthAddress("2026-11-09T06:00:00Z"), `<html><body>${block}</body></html>`);
    await run(internet, "2026-11-09T06:00:00Z");
    expect(textField(asFields(await db.prepare("SELECT posted_on AS p, COALESCE(posted_on, 'none') AS v FROM leads WHERE id = 'comp-neuro:FUTURE11'").first(), "lead"), "v", "lead")).toBe("none");
    const empty = new Internet();
    await run(empty, "2026-11-12T06:00:00Z");
    const status = await db.prepare("SELECT status AS v FROM sources WHERE organisation_id = 'leads-comp-neuro'").first();
    expect(textField(asFields(status, "source"), "v", "source")).toBe("failed");
    expect((await listEvents(db, 200)).some((event) => event.kind === "leads.failed")).toBe(true);
  }, 60000);

  test("the collector runs the leads and closes the roles that have ended", async () => {
    const internet = new Internet();
    internet.answers.set(monthAddress("2026-11-20T06:00:00Z"), month.body);
    const before = integerField(asFields(await db.prepare("SELECT COUNT(*) AS n FROM sources WHERE organisation_id LIKE 'leads-%'").first(), "row"), "n", "row");
    const ended = leadRole({ id: "comp-neuro:OLD", title: "Postdoc BCI old", postedOn: "2026-10-01", link: `${origin(`www.${HOME}`)}/jobs/old` }, { title: "Postdoc BCI old", lab: null, employer: "University of Leeds", place: null, deadline: "2026-11-10", postedOn: null, text: "Brain-computer interface.", descriptionHtml: null, kind: null, opens: true, missing: [] }, "old-lead", "2026-11-01T06:00:00Z");
    await applyPlan(db, LEADS_ORGANISATION, { outcome: "applied", writes: [{ role: ended, misses: 0, missingSince: null, changeStamp: null }], events: [] });
    await collect({ db, store: memoryStore(), catalogue: [], makeClient: () => internet.client(), requestBuild: null, confirmLive: null, labs: null, leads: true }, "2026-11-20T06:00:00Z");
    const sources = integerField(asFields(await db.prepare("SELECT COUNT(*) AS n FROM sources WHERE organisation_id LIKE 'leads-%' AND checked_at LIKE '2026-11-20%'").first(), "row"), "n", "row");
    expect(sources).toBe(2);
    expect(before).toBe(2);
    expect(named(eeglablist).kind).toBe("pipermail");
    expect((await readOrganisationRoles(db, LEADS_ORGANISATION)).find((stored) => stored.role.slug === "old-lead")?.role.closedOn).toBe("2026-11-20");
  }, 60000);

  test("no more than fifteen messages of a Pipermail list are opened in a run, and the rest wait for the next", async () => {
    const internet = new Internet();
    const base = named(eeglablist).indexBase.replace("{year}", "2026");
    const entries = Array.from({ length: 20 }, (_, index) => `<LI><A HREF="03${String(index).padStart(4, "0")}.html">[Eeglablist] Postdoc position number ${index}</A><A NAME="${index}">&nbsp;</A>\n<I>A Person</I>`);
    internet.answers.set(named(eeglablist).url.replace("{year}", "2026"), `<UL>${entries.join("\n")}</UL>`);
    for (let index = 0; index < 20; index += 1) {
      internet.answers.set(`${base}03${String(index).padStart(4, "0")}.html`, "<TITLE>[Eeglablist] Postdoc position</TITLE><I>Mon Nov  2 05:00:00 PST 2026</I><PRE>We are hiring a brain-computer interface postdoc.</PRE>");
    }
    await run(internet, "2026-12-01T06:00:00Z");
    const opened = internet.calls.filter((url) => url.startsWith(`${base}03`));
    expect(opened).toHaveLength(15);
    expect(opened[0]).toBe(`${base}030019.html`);
    expect(opened.at(-1)).toBe(`${base}030005.html`);
    const found = Object.entries(await states()).filter(([id]) => id.startsWith("eeglablist:03"));
    expect(found).toHaveLength(15);
  }, 60000);

  test("only the newest hundred and fifty messages of a year's index are looked at, and a post older than ninety days is rejected without its page being read", async () => {
    const internet = new Internet();
    const entries = Array.from({ length: 200 }, (_, index) => `<LI><A HREF="04${String(index).padStart(4, "0")}.html">[Eeglablist] Conference ${index}</A><A NAME="${index}">&nbsp;</A>\n<I>A Person</I>`);
    internet.answers.set(named(eeglablist).url.replace("{year}", "2026"), `<UL>${entries.join("\n")}</UL>`);
    const old = `<div class="thread"><a name="O1" href="/hyperkitty/list/comp-neuro%40lists.cnsorg.org/thread/OLDPOST1/" class="thread-title">Postdoc BCI old post</a><span class="thread-date d-none" title="June 1, 2026, 9:02 p.m."></span><span class="expander collapsed" style="color: #999">We are hiring a brain-computer interface postdoc. ${origin(`www.${HOME}`)}/jobs/oldpost</span></div>`;
    internet.answers.set(monthAddress("2026-12-10T06:00:00Z"), `<html><body>${old}</body></html>`);
    await run(internet, "2026-12-10T06:00:00Z");
    const found = await states();
    expect(Object.keys(found).filter((id) => id.startsWith("eeglablist:04"))).toHaveLength(150);
    expect(found["comp-neuro:OLDPOST1"]).toBe("rejected");
    expect(internet.calls.some((url) => url.endsWith("/jobs/oldpost"))).toBe(false);
  }, 60000);

  test("a closing date a page gives without its year is counted from the day of the post that led to it, and its place and kind are read from the page", async () => {
    const internet = new Internet();
    const link = `${origin(`www.${HOME}`)}/jobs/plain`;
    const block = `<div class="thread"><a name="P1" href="/hyperkitty/list/comp-neuro%40lists.cnsorg.org/thread/PLAIN111/" class="thread-title">Position in brain-computer interfaces at Leeds</a><span class="thread-date d-none" title="Nov. 16, 2026, 9:02 p.m."></span><span class="expander collapsed" style="color: #999">We are hiring for a brain-computer interface project. ${link}</span></div>`;
    internet.answers.set(monthAddress("2026-12-20T06:00:00Z"), `<html><body>${block}</body></html>`);
    internet.answers.set(link, "<html><head><title>Brain-computer interface researcher</title></head><body><p>Location: Leeds, UK. We are recruiting a postdoctoral researcher for an intracortical brain-computer interface study: brain-computer interface decoding, a brain-computer interface for speech. Apply by 15 January.</p></body></html>");
    expect(await run(internet, "2026-12-20T06:00:00Z")).toMatchObject({ listed: 1 });
    const role = (await readOrganisationRoles(db, LEADS_ORGANISATION)).find((stored) => stored.role.applyUrl === link)?.role;
    expect(role).toMatchObject({ deadline: "2027-01-15", places: ["Leeds, UK"], position: "Postdoc", listedOn: "2026-11-16" });
  }, 60000);
});
