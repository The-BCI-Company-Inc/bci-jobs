import { afterAll, beforeAll, describe, expect, test } from "vitest";
import labsFile from "../../data/labs.json";
import organisationsFile from "../../data/organisations.json";
import jobBank from "../../fixtures/academic/jobbank-feed.json";
import ucsf from "../../fixtures/academic/uc-recruit-ucsf.json";
import { asFields, textField } from "../../src/core/door.ts";
import { parseCatalogue, type CatalogueEntry } from "../../src/core/catalogue.ts";
import { parseRoleDocument } from "../../src/core/parse.ts";
import { parseLabs } from "../../src/core/registry.ts";
import { adapterFor } from "../../worker/adapters/index.ts";
import { employerAndPlace } from "../../worker/adapters/jobbank.ts";
import { collect, type CollectContext } from "../../worker/collect.ts";
import { PoliteClient, type Clock, type TransportResponse } from "../../worker/conduct.ts";
import { type Database } from "../../worker/database.ts";
import { roleFromPosting } from "../../worker/door.ts";
import { listEvents } from "../../worker/events.ts";
import { buildDocument } from "../../worker/snapshot.ts";
import { readOrganisationRoles } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "../collector/memory-store.ts";

const catalogue = parseCatalogue(organisationsFile);
function entryNamed(id: string): CatalogueEntry {
  const found = catalogue.find((entry) => entry.id === id);
  if (found === undefined) {
    throw new Error(`the catalogue has no ${id}`);
  }
  return found;
}

const bank = entryNamed("bci-society-job-bank");
const campus = entryNamed("uc-recruit-ucsf");
const labs = parseLabs(labsFile);

function addressOf(entry: CatalogueEntry): string {
  return adapterFor(entry.vendor)?.listUrl(entry.token) ?? "";
}

describe("the catalogue holds the two feeds", () => {
  test("the Job Bank is one daily source that keeps a post until its end, and the ten UC campuses are daily sources admitted by the registry", () => {
    expect(bank).toMatchObject({ kind: "academic", admission: "company", window: "recent", cadence: "daily", vendor: "jobbank" });
    const campuses = catalogue.filter((entry) => entry.vendor === "ucrecruit");
    expect(campuses).toHaveLength(10);
    expect(campuses.every((entry) => entry.admission === "registry" && entry.kind === "academic" && entry.cadence === "daily" && entry.window === "full")).toBe(true);
    expect(new Set(campuses.map((entry) => new URL(addressOf(entry)).host)).size).toBe(10);
  });
});

describe("the Job Bank feed, as it really was", () => {
  const postings = adapterFor("jobbank")?.parseList(jobBank.body, "feed") ?? [];

  test("six posts, each with its number, its day, and the institution named in its title", () => {
    expect(postings.map((posting) => [posting.sourceId, posting.postedOn, posting.employer])).toEqual([
      ["355610", "2026-11-04", "Northwestern University"],
      ["355476", "2026-10-23", "University of Essex"],
      ["355367", "2026-09-18", "CLEARGAZETEST INC"],
      ["355364", "2026-09-18", "The University of Texas at Austin"],
      ["355271", "2026-08-26", "Dartmouth College"],
      ["355223", "2026-07-02", "Technical University of Munich"],
    ]);
  });

  test("the address is the post on the Society's site with the tracking left off, and the full text comes with the feed", () => {
    const home = new URL(addressOf(bank)).origin;
    expect(postings.every((posting) => posting.applyUrl.startsWith(`${home}/`) && !posting.applyUrl.includes("?") && posting.applyUrl.endsWith("/"))).toBe(true);
    expect(postings.every((posting) => (posting.descriptionHtml ?? "").length > 500)).toBe(true);
  });

  test("a closing date is read when the post states one and left empty when it says open until filled", () => {
    expect(postings.map((posting) => posting.deadline)).toEqual([null, "2026-11-03", null, null, null, null]);
  });

  test("the institution and the place come from the end of a title after a dash, from the name of a university after at, or from the title itself", () => {
    expect(employerAndPlace("Postdoctoral Researcher: Wearables – Dartmouth College, Hanover, New Hampshire, USA")).toEqual({ employer: "Dartmouth College", place: "Hanover, New Hampshire, USA" });
    expect(employerAndPlace("Assistant Professor (Tenure-Track) in Implantable BCIs at the Technical University of Munich")).toEqual({ employer: "Technical University of Munich", place: "" });
    expect(employerAndPlace("Postdoc in the Smith Laboratory, Department of Neurology, Northwestern University")).toEqual({ employer: "Northwestern University", place: "" });
    expect(employerAndPlace("Open position")).toEqual({ employer: null, place: "" });
  });

  test("a body that is not a feed is refused and nothing is guessed", () => {
    expect(() => adapterFor("jobbank")?.parseList("<html>Maintenance</html>", "feed")).toThrow("RSS");
  });
});

describe("the UC Recruit feed, as it really was", () => {
  const postings = adapterFor("ucrecruit")?.parseList(ucsf.body, "ucsf") ?? [];

  test("four entries with their numbers, addresses on the campus site and the final date", () => {
    const home = new URL(addressOf(campus)).origin;
    expect(postings.map((posting) => [posting.sourceId, posting.applyUrl, posting.deadline])).toEqual([
      ["JPF06294", `${home}/JPF06294`, "2028-05-05"],
      ["JPF05881", `${home}/JPF05881`, "2027-06-02"],
      ["JPF06205", `${home}/JPF06205`, "2028-03-23"],
      ["JPF06272", `${home}/JPF06272`, "2028-04-19"],
    ]);
  });
});

describe("a closing date that is really a final date", () => {
  const posting = adapterFor("ucrecruit")?.parseList(ucsf.body, "ucsf")[0];

  test("a date within a year is shown as the date to apply by; one further away is left empty", () => {
    if (posting === undefined) {
      throw new Error("the recorded feed has no entry");
    }
    const sight = { organisation: campus, now: "2026-11-01T06:00:00Z", existing: undefined, takenSlugs: new Set<string>() };
    expect(roleFromPosting({ ...posting, deadline: "2027-03-03" }, sight).deadline).toBe("2027-03-03");
    expect(roleFromPosting({ ...posting, deadline: "2028-05-05" }, sight).deadline).toBeNull();
  });
});

describe("a day of the collector over the two feeds", () => {
  const DAY = "2026-11-01T06:00:00Z";
  let local: LocalDatabase;
  let db: Database;

  class Internet {
    readonly answers = new Map<string, { status: number; body: string }>();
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
        const answer = this.answers.get(url) ?? { status: 404, body: "" };
        return Promise.resolve({ status: answer.status, header: () => null, text: () => Promise.resolve(answer.body) });
      });
    }
  }

  const home = new URL(addressOf(campus)).origin;
  const chang = `<entry><id>${home}/JPF09999</id><published>2026-11-20T10:00:00-08:00</published><updated>2026-11-20T10:00:00-08:00><title>Chang Lab - Postdoctoral Scholar</title><link rel="alternate" type="text/html" href="${home}/JPF09999"/><content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Work with Dr Chang on a speech neuroprosthesis.</p></div></content></entry>`;
  const ucFeed = ucsf.body.replace("</feed>", `${chang.replace("<updated>2026-11-20T10:00:00-08:00>", "<updated>2026-11-20T10:00:00-08:00</updated>")}</feed>`);

  function context(internet: Internet, store = memoryStore()): CollectContext {
    return { db, store, catalogue: [bank, campus], makeClient: () => internet.client(), requestBuild: null, confirmLive: null, labs: () => Promise.resolve(labs) };
  }

  beforeAll(async () => {
    local = await openLocalDatabase("feeds");
    db = local.db;
  }, 60000);

  afterAll(async () => {
    await local.dispose();
  });

  test("every Job Bank post still within ninety days is listed with its institution and position (the sixth, from July, is not), and only the UC posting that names a lab of the registry is", async () => {
    const internet = new Internet();
    internet.answers.set(addressOf(bank), { status: 200, body: jobBank.body });
    internet.answers.set(addressOf(campus), { status: 200, body: ucFeed });
    await collect(context(internet), DAY);
    const banked = await readOrganisationRoles(db, bank.id);
    expect(banked.map((entry) => entry.role.employer).sort()).toEqual(["CLEARGAZETEST INC", "Dartmouth College", "Northwestern University", "The University of Texas at Austin", "University of Essex"]);
    expect(banked.every((entry) => entry.role.kind === "academic")).toBe(true);
    const northwestern = banked.find((entry) => entry.role.employer === "Northwestern University")?.role;
    expect(northwestern).toMatchObject({ position: "Postdoc", deadline: null });
    expect(banked.find((entry) => entry.role.employer === "University of Essex")?.role.deadline).toBe("2026-11-03");
    const campuses = await readOrganisationRoles(db, campus.id);
    expect(campuses.map((entry) => entry.role.title)).toEqual(["Chang Lab - Postdoctoral Scholar"]);
    expect(campuses[0]?.role).toMatchObject({ employer: "University of California, San Francisco", kind: "academic", position: "Postdoc", applyUrl: `${home}/JPF09999` });
    expect(textField(asFields(await db.prepare("SELECT etag FROM sources WHERE organisation_id = 'rules'").first(), "rules"), "etag", "rules")).toHaveLength(16);
  }, 60000);

  test("the published document has an organisation for every institution, so it reads back", async () => {
    const document = await buildDocument(db, catalogue, DAY);
    const names = document.organisations.map((organisation) => organisation.name);
    expect(names).toEqual(expect.arrayContaining(["Northwestern University", "University of Essex", "The University of Texas at Austin", "University of California, San Francisco"]));
    expect(parseRoleDocument(JSON.parse(JSON.stringify(document))).roles.length).toBe(document.roles.length);
  }, 60000);

  test("a daily source is not read again the same day, and is read again the next", async () => {
    const internet = new Internet();
    internet.answers.set(addressOf(bank), { status: 200, body: jobBank.body });
    internet.answers.set(addressOf(campus), { status: 200, body: ucFeed });
    await collect(context(internet), "2026-11-01T09:00:00Z");
    expect(internet.calls.filter((url) => url === addressOf(bank) || url === addressOf(campus))).toEqual([]);
    await collect(context(internet), "2026-11-02T06:30:00Z");
    expect(internet.calls.filter((url) => url === addressOf(bank) || url === addressOf(campus)).sort()).toEqual([addressOf(bank), addressOf(campus)].sort());
  }, 60000);

  test("a campus that answers 429 is stopped, says so, and loses no role it already had", async () => {
    const internet = new Internet();
    internet.answers.set(addressOf(bank), { status: 200, body: jobBank.body });
    internet.answers.set(addressOf(campus), { status: 429, body: "slow down" });
    await collect(context(internet), "2026-11-03T06:00:00Z");
    const campuses = await readOrganisationRoles(db, campus.id);
    expect(campuses.filter((entry) => entry.role.closedOn === null)).toHaveLength(1);
    const failed = (await listEvents(db, 300)).filter((entry) => entry.kind === "source.failed" && entry.detail["organisation"] === campus.id);
    expect(failed[0]?.detail["reason"]).toContain("429");
    internet.calls.length = 0;
    await collect(context(internet), "2026-11-03T12:00:00Z");
    expect(internet.calls.filter((url) => url === addressOf(campus))).toEqual([]);
  }, 60000);

  test("a Job Bank post that fell out of the feed stays open until its closing date or its ninetieth day, and then closes", async () => {
    const internet = new Internet();
    const emptyFeed = jobBank.body.replace(/<item>[\s\S]*<\/item>/, "");
    internet.answers.set(addressOf(bank), { status: 200, body: emptyFeed });
    internet.answers.set(addressOf(campus), { status: 200, body: ucFeed });
    const openEmployers = async (): Promise<string[]> => (await readOrganisationRoles(db, bank.id)).filter((entry) => entry.role.closedOn === null).map((entry) => entry.role.employer).sort();
    expect(await openEmployers()).toHaveLength(5);
    await collect(context(internet), "2026-11-04T06:00:00Z");
    expect(await openEmployers()).toEqual(["CLEARGAZETEST INC", "Dartmouth College", "Northwestern University", "The University of Texas at Austin"]);
    await collect(context(internet), "2027-02-10T06:00:00Z");
    expect(await openEmployers()).toEqual([]);
  }, 60000);
});
