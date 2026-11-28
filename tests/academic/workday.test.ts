import { afterAll, beforeAll, describe, expect, test } from "vitest";
import labsFile from "../../data/labs.json";
import organisationsFile from "../../data/organisations.json";
import tenantsFile from "../../data/workday-tenants.json";
import detailFixture from "../../fixtures/academic/workday-cmu-detail.json";
import searchFixture from "../../fixtures/academic/workday-cmu-search.json";
import { parseCatalogue, type CatalogueEntry } from "../../src/core/catalogue.ts";
import { parseLabs } from "../../src/core/registry.ts";
import { asFields, textField } from "../../src/core/door.ts";
import { parseWorkday } from "../../src/core/workday.ts";
import { adapterFor } from "../../worker/adapters/index.ts";
import { collect, type CollectContext } from "../../worker/collect.ts";
import { PoliteClient, type Clock, type TransportResponse } from "../../worker/conduct.ts";
import { type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { readOrganisationRoles } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "../collector/memory-store.ts";

const catalogue = parseCatalogue(organisationsFile);
const labs = parseLabs(labsFile);
const workday = parseWorkday(tenantsFile);
const cmu = entryNamed("workday-cmu");
const adapter = adapterFor("workday");

function entryNamed(id: string): CatalogueEntry {
  const found = catalogue.find((entry) => entry.id === id);
  if (found === undefined) {
    throw new Error(`the catalogue has no ${id}`);
  }
  return found;
}

function workdayAdapter(): NonNullable<typeof adapter> {
  if (adapter === undefined) {
    throw new Error("there is no Workday adapter");
  }
  return adapter;
}

function bodyJson(body: string): unknown {
  const parsed: unknown = JSON.parse(body);
  return parsed;
}

function searchTextOf(body: string): string {
  return textField(asFields(bodyJson(body), "search"), "searchText", "search");
}

describe("the Workday tenants are data", () => {
  test("every tenant has a catalogue entry that names it, and every Workday entry names a tenant", () => {
    const entries = catalogue.filter((entry) => entry.vendor === "workday");
    expect(entries.map((entry) => entry.token).sort()).toEqual(workday.tenants.map((tenant) => tenant.token).sort());
    expect(workday.tenants).toHaveLength(10);
    expect(workday.terms).toContain("brain-computer interface");
  });

  test("a tenant that is not a Workday origin, has a strange site name or appears twice is refused", () => {
    const good = workday.tenants[0];
    expect(() => parseWorkday({ terms: ["x"], tenants: [{ ...good, origin: "https://example.com/" }] })).toThrow("Workday origin");
    expect(() => parseWorkday({ terms: ["x"], tenants: [{ ...good, site: "a/b" }] })).toThrow("site name");
    expect(() => parseWorkday({ terms: ["x"], tenants: [good, good] })).toThrow("appears twice");
    expect(() => parseWorkday({ terms: [""], tenants: [] })).toThrow("search term");
  });

  test("a token that is not a listed tenant has no address", () => {
    expect(() => workdayAdapter().listUrl("elsewhere")).toThrow("tenant");
  });
});

describe("a tenant's search and posting, as they really were", () => {
  test("the search is a POST to the tenant's own jobs address, once for each term, asking for twenty", () => {
    expect(workdayAdapter().listUrl("cmu")).toBe(searchFixture.url);
    const bodies = workdayAdapter().listBodies?.("cmu") ?? [];
    expect(bodies).toHaveLength(workday.terms.length);
    expect(bodies.map(bodyJson)).toContainEqual({ appliedFacets: {}, limit: 20, offset: 0, searchText: "brain-computer interface" });
  });

  test("the list gives each opening its number, title and place, with the address a person opens", () => {
    const postings = workdayAdapter().parseList(searchFixture.body, "cmu");
    expect(postings.map((posting) => posting.sourceId)).toEqual(["2025357", "2024962", "2025341", "2025358", "2024844"]);
    expect(postings[1]).toMatchObject({ place: "Pittsburgh, PA", postedOn: null });
    expect(postings[1]?.title.startsWith("Postdoctoral Research Associate")).toBe(true);
    expect(postings[0]?.applyUrl).toBe(`${workday.tenants.find((tenant) => tenant.token === "cmu")?.origin}/CMU/job/Pittsburgh-PA/Technical-Project-Manager---College-of-Engineering---Engineering-Research-Accelerator_2025357`);
  });

  test("the address of an opening's own data is the tenant's API with the same path, and the data gives its text, place and the day it was posted", () => {
    const [first] = workdayAdapter().parseList(searchFixture.body, "cmu");
    expect(first === undefined ? null : workdayAdapter().detailUrl("cmu", first)).toBe(detailFixture.url);
    const detail = workdayAdapter().parseDetail(detailFixture.body);
    expect(detail).toMatchObject({ place: "Pittsburgh, PA", postedOn: "2026-11-17" });
    expect(detail?.title?.startsWith("Technical Project Manager")).toBe(true);
    expect(detail?.descriptionHtml).toContain("Carnegie Mellon");
  });

  test("an address that is not the tenant's own is not asked for, and a body that is not the vendor's shape is refused saying where", () => {
    const stranger = { sourceId: "1", title: "x", place: "", remote: false, postedOn: null, employer: null, deadline: null, changeStamp: "-", applyUrl: "https://example.com/", descriptionHtml: null, pay: null };
    expect(workdayAdapter().detailUrl("cmu", stranger)).toBeNull();
    expect(() => workdayAdapter().parseList("<html>", "cmu")).toThrow("not JSON");
    expect(() => workdayAdapter().parseList(JSON.stringify({ jobPostings: [{ title: "x" }] }), "cmu")).toThrow("workday list.jobPostings[0].externalPath");
    expect(() => workdayAdapter().parseDetail(JSON.stringify({ nothing: 1 }))).toThrow("jobPostingInfo");
  });
});

describe("a day of the collector over a tenant", () => {
  const DAY = "2026-11-28T06:00:00Z";
  let local: LocalDatabase;
  let db: Database;

  class Internet {
    readonly answers = new Map<string, string>();
    readonly posts: { url: string; body: string }[] = [];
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
      return new PoliteClient(this.clock, (url, _headers, init): Promise<TransportResponse> => {
        this.calls.push(url);
        if (init?.method === "POST") {
          this.posts.push({ url, body: typeof init.body === "string" ? init.body : "" });
        }
        const body = this.answers.get(url);
        const status = url.endsWith("/robots.txt") ? 404 : this.status !== 200 ? this.status : body === undefined ? 404 : 200;
        return Promise.resolve({ status, header: () => null, text: () => Promise.resolve(body ?? "") });
      });
    }
  }

  function context(internet: Internet): CollectContext {
    return { db, store: memoryStore(), catalogue: [cmu], makeClient: () => internet.client(), requestBuild: null, confirmLive: null, labs: () => Promise.resolve(labs) };
  }

  function posting(id: string, title: string): object {
    return { title, externalPath: `/job/Pittsburgh-PA/${title.replace(/\W+/g, "-")}_${id}`, locationsText: "Pittsburgh, PA", postedOn: "Posted 3 Days Ago", bulletFields: [id] };
  }

  function detailOf(title: string, text: string): string {
    return JSON.stringify({ jobPostingInfo: { title, jobDescription: `<p>${text}</p>`, location: "Pittsburgh, PA", startDate: "2026-11-20", jobReqId: "x" }, hiringOrganization: { name: "Carnegie Mellon University" } });
  }

  beforeAll(async () => {
    local = await openLocalDatabase("workday");
    db = local.db;
  }, 60000);

  afterAll(async () => {
    await local.dispose();
  });

  test("every term is searched once, the same opening found by two terms is read once, and one that passes the rule is listed as an academic opening with its place and day", async () => {
    const internet = new Internet();
    const strong = posting("7001", "Postdoctoral Researcher in Brain-Computer Interfaces");
    const weak = posting("7002", "Facilities Coordinator");
    internet.answers.set(workdayAdapter().listUrl("cmu"), JSON.stringify({ total: 2, jobPostings: [strong, weak] }));
    const base = workdayAdapter().listUrl("cmu");
    const strongPath = "/job/Pittsburgh-PA/Postdoctoral-Researcher-in-Brain-Computer-Interfaces_7001";
    const weakPath = "/job/Pittsburgh-PA/Facilities-Coordinator_7002";
    internet.answers.set(`${base.replace(/\/jobs$/, "")}${strongPath}`, detailOf("Postdoctoral Researcher in Brain-Computer Interfaces", "We study intracortical brain-computer interface decoding of motor cortex activity in people with paralysis."));
    internet.answers.set(`${base.replace(/\/jobs$/, "")}${weakPath}`, detailOf("Facilities Coordinator", "Keep the building clean."));
    await collect(context(internet), DAY);
    expect(internet.posts.map((post) => searchTextOf(post.body))).toEqual(workday.terms);
    expect(internet.calls.filter((url) => url.endsWith(strongPath))).toHaveLength(1);
    const roles = await readOrganisationRoles(db, cmu.id);
    expect(roles.map((entry) => entry.role.title)).toEqual(["Postdoctoral Researcher in Brain-Computer Interfaces"]);
    expect(roles[0]?.role).toMatchObject({ kind: "academic", position: "Postdoc", places: ["Pittsburgh, PA"], listedOn: "2026-11-20" });
  }, 60000);

  test("the next day neither opening is read again, whether it was listed or not", async () => {
    const internet = new Internet();
    internet.answers.set(workdayAdapter().listUrl("cmu"), JSON.stringify({ total: 2, jobPostings: [posting("7001", "Postdoctoral Researcher in Brain-Computer Interfaces"), posting("7002", "Facilities Coordinator")] }));
    await collect(context(internet), "2026-11-29T06:30:00Z");
    expect(internet.calls.filter((url) => url.includes("/job/"))).toEqual([]);
    expect((await readOrganisationRoles(db, cmu.id)).map((entry) => entry.role.title)).toEqual(["Postdoctoral Researcher in Brain-Computer Interfaces"]);
  }, 60000);

  test("when the tenant says stop, the host is left alone and the source is recorded as failed", async () => {
    const internet = new Internet();
    internet.status = 429;
    await collect(context(internet), "2026-12-05T06:00:00Z");
    expect(internet.posts).toHaveLength(1);
    const kinds = (await listEvents(db, 50)).filter((event) => JSON.stringify(event.detail).includes("workday-cmu")).map((event) => event.kind);
    expect(kinds).toContain("source.failed");
  }, 60000);
  test("when the tenant answers with an error the other searches are not sent, and no more than twenty openings are read in a run", async () => {
    const failing = new Internet();
    failing.status = 500;
    await collect(context(failing), "2026-12-06T06:00:00Z");
    expect(failing.posts).toHaveLength(1);
    const internet = new Internet();
    const many = Array.from({ length: 25 }, (_, index) => posting(`8${String(index).padStart(3, "0")}`, `Postdoctoral Researcher in Brain-Computer Interfaces ${index}`));
    internet.answers.set(workdayAdapter().listUrl("cmu"), JSON.stringify({ total: 25, jobPostings: many }));
    await collect(context(internet), "2026-12-07T06:00:00Z");
    expect(internet.calls.filter((url) => url.includes("/job/"))).toHaveLength(20);
  }, 60000);
});
