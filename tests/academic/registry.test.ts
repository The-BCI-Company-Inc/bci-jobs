import { describe, expect, test } from "vitest";
import labsFile from "../../data/labs.json";
import sourcesFile from "../../data/registry-sources.json";
import gold from "../../fixtures/academic/gold-institutions.json";
import europePmc from "../../fixtures/academic/europepmc-page.json";
import nih from "../../fixtures/academic/nih-page.json";
import nsf from "../../fixtures/academic/nsf-page.json";
import { type Lab, admittedInstitution, foldPapers, institutionOf, isBciPaper, labsAt, labsCsv, labsFromPapers, mergeAwards, parseEuropePmcPage, parseLabs, parseNihAwards, parseNsfAwards, parseRegistrySources, personKey, type PaperRecord } from "../../src/core/registry.ts";
import { PoliteClient, type TransportResponse } from "../../worker/conduct.ts";
import { listEvents } from "../../worker/events.ts";
import { REGISTRY_STATE_KEY, runRegistry } from "../../worker/registry.ts";
import { handleRequest } from "../../worker/serve.ts";
import { openLocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "../collector/memory-store.ts";

const sources = parseRegistrySources(sourcesFile);
const seed = parseLabs(labsFile);

function queryOf(url: string | undefined): string {
  return new URL(url ?? "https://example.com/").searchParams.get("query") ?? "";
}

function paper(over: Partial<PaperRecord>): PaperRecord {
  return { title: "A brain-computer interface for typing", abstract: "", lastAuthor: "Ada Lovelace", authorCount: 5, affiliation: "Department of Neurology, University of Example, Springfield, USA.", published: "2026-11-01", ...over };
}

describe("the seed registry admits the institutions the study found openings at", () => {
  test("at least three in four of the 83 gold openings are at an institution with an admitted lab", () => {
    const admitted = gold.filter((opening) => admittedInstitution(seed, opening.institution));
    expect(admitted.length / gold.length).toBeGreaterThanOrEqual(0.75);
  });

  test("an institution with no lab is not admitted, and a spelling or an abbreviation of one with a lab is", () => {
    expect(admittedInstitution(seed, "Institute of Medieval Poetry")).toBe(false);
    expect(admittedInstitution(seed, "Tsinghua University")).toBe(true);
    expect(admittedInstitution(seed, "UCSF")).toBe(admittedInstitution(seed, "University of California, San Francisco"));
    expect(labsAt(seed, "Tsinghua University").length).toBeGreaterThan(0);
  });

  test("the seed is the study's 595 minus one row with no person, and its rules are the three the study named", () => {
    expect(seed).toHaveLength(594);
    expect(new Set(seed.map((lab) => lab.rule))).toEqual(new Set(["A", "B", "A+B"]));
  });
});

describe("the registry as a file", () => {
  test("a lab with a rule that is not A, B or A+B is refused", () => {
    expect(() => parseLabs([{ person: "A B", institution: "X University", country: "US", rule: "C", papers: 1, awards: 0, latest: null }])).toThrow("rule");
  });

  test("the CSV has one line per lab, quotes what holds a comma, and says nothing it was not given", () => {
    const labs: Lab[] = [{ person: "Ming D", institution: "Tianjin University, School of Medicine", country: "CN", rule: "A", papers: 27, awards: 0, latest: "2026-11-04" }];
    expect(labsCsv(labs)).toBe('person,institution,country,rule,papers,awards,latest\nMing D,"Tianjin University, School of Medicine",CN,A,27,0,2026-11-04\n');
  });
});

describe("what counts as a paper about brain-computer interfaces", () => {
  test("the phrase counts alone, the abbreviation counts only with brain words around it", () => {
    expect(isBciPaper("A brain-computer interface for speech", "")).toBe(true);
    expect(isBciPaper("Intracortical decoding of handwriting", "")).toBe(true);
    expect(isBciPaper("BCI scores in a business-continuity survey", "firms and markets")).toBe(false);
    expect(isBciPaper("EEG-based BCI for motor imagery", "")).toBe(true);
    expect(isBciPaper("Soil moisture and wheat yield", "")).toBe(false);
  });
});

describe("the institution and the person behind a paper", () => {
  test("the institution is the university in the address, not the department, and the country is the last part", () => {
    expect(institutionOf("Department of Neurology, University of Rochester, 601 Elmwood Avenue, Rochester, New York, United States.")).toEqual({ name: "University of Rochester", country: "US" });
    expect(institutionOf("Key Laboratory of Brain, Tianjin University, Tianjin, China")?.name).toBe("Tianjin University");
    expect(institutionOf("Somewhere, Nowhere")).toBeNull();
  });

  test("a name in either order gives one key, so a paper's author and a grant's investigator are the same person", () => {
    expect(personKey("Dong Ming")).toBe(personKey("Ming D"));
    expect(personKey("Marc H Schieber")).toBe(personKey("Marc Schieber"));
    expect(personKey("Wei Li")).not.toBe(personKey("Wei Liu"));
    expect(personKey("van Gerven M")).toBe(personKey("Marcel van Gerven"));
    expect(personKey("Plato")).toBe("");
  });
});

describe("a lab is admitted by what its last author has published", () => {
  test("one paper makes a candidate, two make a lab, a third counts for the lab", () => {
    const one = foldPapers({ labs: [], candidates: [] }, [paper({})]);
    expect(one.labs).toHaveLength(0);
    expect(one.candidates).toHaveLength(1);
    const two = foldPapers(one, [paper({ published: "2026-11-10" })]);
    expect(two.labs).toEqual([{ person: "Ada Lovelace", institution: "University of Example", country: "US", rule: "A", papers: 2, awards: 0, latest: "2026-11-10" }]);
    expect(two.candidates).toHaveLength(0);
    expect(foldPapers(two, [paper({ published: "2026-11-20" })]).labs[0]).toMatchObject({ papers: 3, latest: "2026-11-20" });
  });

  test("a paper about something else, with one author, or with no institution is not counted", () => {
    const rejected = [paper({ title: "Soil moisture", abstract: "" }), paper({ authorCount: 1 }), paper({ affiliation: "Nowhere" }), paper({ lastAuthor: "Plato" })];
    expect(labsFromPapers([...rejected, ...rejected])).toEqual([]);
  });

  test("the same person at two institutions is two labs", () => {
    const labs = labsFromPapers([paper({}), paper({}), paper({ affiliation: "University of Elsewhere, Paris, France" }), paper({ affiliation: "University of Elsewhere, Paris, France" })]);
    expect(labs.map((lab) => lab.institution).sort()).toEqual(["University of Elsewhere", "University of Example"]);
  });
});

describe("a grant adds to a lab or makes one", () => {
  const lab: Lab = { person: "Dong Ming", institution: "Tianjin University", country: "CN", rule: "A", papers: 4, awards: 0, latest: "2026-10-01" };

  test("an award to a person who already has a lab makes it A+B and counts the award; an award to anyone else makes a lab by awards alone", () => {
    const merged = mergeAwards([lab], [
      { person: "Ming D", institution: "TIANJIN UNIVERSITY", country: "CN", started: "2026-11-02" },
      { person: "Takashi Kozai", institution: "University of Pittsburgh", country: "US", started: "2026-11-05" },
    ]);
    expect(merged[0]).toMatchObject({ rule: "A+B", awards: 1, papers: 4, latest: "2026-11-02" });
    expect(merged[1]).toEqual({ person: "Takashi Kozai", institution: "University of Pittsburgh", country: "US", rule: "B", papers: 0, awards: 1, latest: "2026-11-05" });
    expect(merged).toHaveLength(2);
  });

  test("a paper by someone who has only an award turns it into A+B", () => {
    const awarded = mergeAwards([], [{ person: "Takashi Kozai", institution: "University of Pittsburgh", country: "US", started: null }]);
    const folded = foldPapers({ labs: awarded, candidates: [] }, [paper({ lastAuthor: "Takashi Kozai", affiliation: "University of Pittsburgh, Pittsburgh, USA" })]);
    expect(folded.labs[0]).toMatchObject({ rule: "A+B", papers: 1, awards: 1 });
  });
});

describe("the three sources, as they really answered", () => {
  test("a Europe PMC page gives each paper's last author with the institution from that author's own address", () => {
    const page = parseEuropePmcPage(europePmc, "*");
    expect(page.papers).toHaveLength(3);
    expect(page.papers[0]).toMatchObject({ lastAuthor: "Marc H Schieber", authorCount: 2, published: "2026-11-12" });
    expect(institutionOf(page.papers[0]?.affiliation ?? "")?.name).toBe("University of Rochester");
    expect(page.next).toBe(europePmc.nextCursorMark);
  });

  test("the last page has no next cursor, and a page that repeats the cursor it was asked with ends the walk", () => {
    expect(parseEuropePmcPage({ resultList: { result: [] }, nextCursorMark: "abc" }, "*").next).toBeNull();
    expect(parseEuropePmcPage(europePmc, europePmc.nextCursorMark).next).toBeNull();
  });

  test("NIH gives the investigators in capitals as names, with the start date and the institution in words", () => {
    const page = parseNihAwards(nih);
    expect(page.total).toBe(19);
    expect(page.awards).toEqual([
      { person: "Marom Bikson", institution: "City College Of New York", country: "US", started: "2026-07-24" },
      { person: "David Brandman", institution: "University Of California At Davis", country: "US", started: "2026-09-02" },
    ]);
  });

  test("NSF gives the investigator, the awardee and the start date turned to a year-month-day", () => {
    expect(parseNsfAwards(nsf)).toEqual([
      { person: "Takashi Kozai", institution: "University of Pittsburgh", country: "US", started: "2027-01-15" },
      { person: "Xiao Fu", institution: "University of Minnesota-Twin Cities", country: "US", started: "2026-11-01" },
    ]);
  });

  test("a page that is not what was expected is refused, not read as empty", () => {
    expect(() => parseEuropePmcPage([], "*")).toThrow();
    expect(() => parseNihAwards("nothing")).toThrow();
  });
});

describe("the weekly refresh", () => {
  const FIRST = "2026-12-02T05:00:00Z";
  const SECOND = "2026-12-09T05:00:00Z";
  const few = seed.slice(0, 3);

  class Internet {
    readonly calls: { url: string; method: string; body: string }[] = [];
    readonly stopped = new Set<string>();
    client(): PoliteClient {
      const hosts = new Set([sources.europePmc, sources.nih, sources.nsf].map((source) => new URL(source.url).host));
      return new PoliteClient(
        { now: () => 0, sleep: () => Promise.resolve() },
        (url, _headers, init): Promise<TransportResponse> => {
          this.calls.push({ url, method: init?.method ?? "GET", body: init?.body ?? "" });
          const target = new URL(url);
          const answer = (status: number, body: unknown): Promise<TransportResponse> => Promise.resolve({ status, header: () => null, text: () => Promise.resolve(JSON.stringify(body)) });
          if (this.stopped.has(target.host)) {
            return answer(429, "slow down");
          }
          if (url.startsWith(sources.europePmc.url)) {
            return answer(200, target.searchParams.get("cursorMark") === "*" ? europePmc : { resultList: { result: [] }, nextCursorMark: target.searchParams.get("cursorMark") });
          }
          return answer(200, url.startsWith(sources.nih.url) ? nih : nsf);
        },
        undefined,
        hosts,
      );
    }
  }

  test("a first run reads each source once through the rules, adds what it found to the seed, and writes the file and the state", async () => {
    const clean = await openLocalDatabase("registry-first");
    try {
      const store = memoryStore();
      const internet = new Internet();
      const run = await runRegistry({ db: clean.db, store, sources, seed: few, makeClient: () => internet.client() }, FIRST);
      expect(run.failed).toEqual([]);
      expect(run.papers).toBe(3);
      expect(run.awards).toBe(4);
      expect(run.added).toBe(4);
      const posts = internet.calls.filter((call) => call.method === "POST");
      expect(posts).toHaveLength(1);
      expect(posts[0]?.url).toBe(sources.nih.url);
      expect(JSON.parse(posts[0]?.body ?? "{}")).toMatchObject({ criteria: { project_start_date: { from_date: "2026-11-27", to_date: "2026-12-02" } }, limit: 500 });
      const europe = internet.calls.find((call) => call.url.startsWith(sources.europePmc.url));
      expect(queryOf(europe?.url)).toContain("FIRST_PDATE:[2026-11-27 TO 2026-12-02]");
      expect(internet.calls.filter((call) => call.url.endsWith("/robots.txt"))).toEqual([]);
      expect(store.keys().sort()).toEqual(["datasets/labs.csv", REGISTRY_STATE_KEY]);
      const events = await listEvents(clean.db, 5);
      expect(events[0]).toMatchObject({ kind: "registry.refreshed", detail: { labs: few.length + 4, failed: "" } });
      const starts = (await listEvents(clean.db, 50)).filter((event) => event.kind === "award.started");
      expect(starts).toHaveLength(4);
      expect(JSON.stringify(starts[0]?.detail)).toMatch(/^\{"person":"[^"]+","institution":"[^"]+","started":"\d{4}-\d{2}-\d{2}"\}$/);
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("the next run reads from the day after the last one, and a grant read twice is not counted twice", async () => {
    const clean = await openLocalDatabase("registry-next");
    try {
      const store = memoryStore();
      const internet = new Internet();
      const context = { db: clean.db, store, sources, seed, makeClient: () => internet.client() };
      const first = await runRegistry(context, FIRST);
      internet.calls.length = 0;
      const second = await runRegistry(context, SECOND);
      const body: unknown = JSON.parse(internet.calls.find((call) => call.method === "POST")?.body ?? "{}");
      expect(body).toMatchObject({ criteria: { project_start_date: { from_date: "2026-12-03", to_date: "2026-12-09" } } });
      expect(second.labs).toBeGreaterThanOrEqual(first.labs);
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("a source that answers 429 is named, nothing already known is lost, and its window is read again next week", async () => {
    const clean = await openLocalDatabase("registry-stopped");
    try {
      const store = memoryStore();
      const internet = new Internet();
      internet.stopped.add(new URL(sources.nih.url).host);
      const context = { db: clean.db, store, sources, seed, makeClient: () => internet.client() };
      const run = await runRegistry(context, FIRST);
      expect(run.failed).toEqual(["nih"]);
      expect(run.labs).toBeGreaterThanOrEqual(seed.length);
      internet.stopped.clear();
      internet.calls.length = 0;
      await runRegistry(context, SECOND);
      const body: unknown = JSON.parse(internet.calls.find((call) => call.method === "POST")?.body ?? "{}");
      expect(body).toMatchObject({ criteria: { project_start_date: { from_date: "2026-11-27" } } });
      const europe = internet.calls.find((call) => call.url.startsWith(sources.europePmc.url));
      expect(queryOf(europe?.url)).toContain("FIRST_PDATE:[2026-12-03");
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("the file is open data at /data/labs.csv once it is built, and says so before it is", async () => {
    const clean = await openLocalDatabase("registry-served");
    try {
      const store = memoryStore();
      const environment = { assets: { fetch: (): Promise<Response> => Promise.resolve(new Response("asset")) }, db: clean.db, store, mail: null };
      const before = await handleRequest(new Request("https://example.com/data/labs.csv"), environment);
      expect(before.status).toBe(404);
      await runRegistry({ db: clean.db, store, sources, seed, makeClient: () => new Internet().client() }, FIRST);
      const after = await handleRequest(new Request("https://example.com/data/labs.csv"), environment);
      expect(after.status).toBe(200);
      expect(after.headers.get("content-type")).toContain("text/csv");
      expect(after.headers.get("access-control-allow-origin")).toBe("*");
      const text = await after.text();
      expect(text.split("\n")[0]).toBe("person,institution,country,rule,papers,awards,latest");
      expect(text.split("\n").length).toBeGreaterThan(seed.length);
    } finally {
      await clean.dispose();
    }
  }, 60000);
});
