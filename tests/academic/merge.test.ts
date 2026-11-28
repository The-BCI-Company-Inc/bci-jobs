import { afterAll, beforeAll, describe, expect, test } from "vitest";
import goldPairs from "../../fixtures/academic/merge-gold.json";
import organisationsFile from "../../data/organisations.json";
import { parseCatalogue } from "../../src/core/catalogue.ts";
import { mergeRoles, normalAddress, sameOpening, titleWords } from "../../src/core/merge.ts";
import { type Role } from "../../src/core/role.ts";
import { type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { publishSnapshot } from "../../worker/snapshot.ts";
import { sourceRank } from "../../worker/sightings.ts";
import { vendorOrigin } from "../../worker/adapters/vendor-hosts.ts";
import { applyPlan } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "../collector/memory-store.ts";

const catalogue = parseCatalogue(organisationsFile);

interface Seen {
  readonly vendor: string;
  readonly ref: string;
  readonly employer: string;
  readonly title: string;
  readonly on: string;
  readonly url: string;
  readonly text?: string;
  readonly position?: Role["position"];
  readonly lab?: string | null;
  readonly deadline?: string | null;
}

function roleOf(seen: Seen): Role {
  return {
    id: `${seen.vendor}:${seen.vendor}:${seen.ref}`,
    slug: `${seen.vendor}-${seen.ref}`.toLowerCase(),
    title: seen.title,
    employer: seen.employer,
    lab: seen.lab ?? null,
    places: [],
    remote: false,
    fn: "Not stated",
    level: "Not stated",
    pay: null,
    modality: "Not stated",
    modalityBasis: "none",
    listedOn: seen.on,
    confirmedOpenAt: `${seen.on}T06:00:00Z`,
    updatedAt: `${seen.on}T06:00:00Z`,
    closedOn: null,
    foundAt: `${seen.on}T06:00:00Z`,
    applyUrl: seen.url,
    description: seen.text === undefined ? [] : [{ kind: "paragraph", text: seen.text }],
    drawn: false,
    kind: "academic",
    position: seen.position ?? null,
    deadline: seen.deadline ?? null,
  };
}

const HOME = "https://example.com/";
const bankOrigin = vendorOrigin("jobbank", "x");

function pair(left: Seen, right: Seen): string | null {
  return sameOpening(roleOf(left), roleOf(right));
}

describe("the eight gold openings seen in more than one place", () => {
  const cases = goldPairs;

  test("seven of the eight are one role, each for the reason it can be proved, and the one that cannot be proved stays two", () => {
    for (const entry of cases) {
      expect(pair(entry.left, entry.right), entry.name).toBe(entry.merges);
    }
    expect(cases.filter((entry) => entry.merges !== null)).toHaveLength(7);
  });

  test("the order of the two does not matter", () => {
    for (const entry of cases) {
      expect(pair(entry.right, entry.left), entry.name).toBe(entry.merges);
    }
  });
});

describe("thirty planted pairs that are not the same opening", () => {
  const lab = { employer: "University of Pittsburgh", position: "Postdoc" as const };
  const topics = [
    ["Postdoc in the Collinger laboratory: somatosensory feedback", "Postdoc in the Collinger laboratory: motor decoding of grasp"],
    ["Postdoctoral fellow, Slutzky lab: speech decoding", "Postdoctoral fellow, Slutzky lab: stroke rehabilitation"],
    ["Postdoc, Chestek lab: intracortical finger decoding", "Postdoc, Chestek lab: spinal cord stimulation"],
    ["Postdoc in the Shenoy group: optical neuromodulation", "Postdoc in the Shenoy group: motor cortex dynamics"],
    ["Research fellow, Pandarinath lab: latent dynamics", "Research fellow, Pandarinath lab: robust neural decoders"],
    ["Postdoc, Hochberg group: clinical trial coordination", "Postdoc, Hochberg group: speech neuroprosthesis modelling"],
    ["Postdoc, Chang lab: cortical stimulation mapping", "Postdoc, Chang lab: vocal tract articulation decoding"],
    ["Postdoc, Orsborn lab: adaptive decoding in monkeys", "Postdoc, Orsborn lab: closed loop stimulation devices"],
    ["Postdoc, Schieber lab: peripheral nerve interfaces", "Postdoc, Schieber lab: hand kinematics in motor cortex"],
    ["Postdoc, Gilja lab: ultra low power implants", "Postdoc, Gilja lab: electrode materials and packaging"],
  ] as const;
  const institutions = ["University of Pittsburgh", "University of Michigan", "Stanford University", "Brown University", "Northwestern University", "University of Chicago", "Carnegie Mellon University", "University of Washington", "Johns Hopkins University", "Columbia University"];

  test("two different topics in one laboratory, the same week, are two roles", () => {
    for (const [index, [first, second]] of topics.entries()) {
      expect(pair({ vendor: "a", ref: `t${index}a`, ...lab, title: first, on: "2026-11-10", url: `${HOME}a/${index}` }, { vendor: "b", ref: `t${index}b`, ...lab, title: second, on: "2026-11-12", url: `${HOME}b/${index}` }), first).toBeNull();
    }
  });

  test("the same title at two institutions is two roles", () => {
    for (const [index, first] of institutions.entries()) {
      const second = institutions[(index + 1) % institutions.length] ?? first;
      expect(pair({ vendor: "a", ref: `i${index}a`, employer: first, title: "Postdoctoral Researcher in Brain-Computer Interfaces", on: "2026-11-10", url: `${HOME}c/${index}` }, { vendor: "b", ref: `i${index}b`, employer: second, title: "Postdoctoral Researcher in Brain-Computer Interfaces", on: "2026-11-10", url: `${HOME}d/${index}` }), first).toBeNull();
    }
  });

  test("the same title at one institution more than three weeks apart is two roles", () => {
    for (const gap of [22, 30, 45, 60, 90]) {
      const later = new Date(Date.UTC(2026, 8, 1) + gap * 86_400_000).toISOString().slice(0, 10);
      expect(pair({ vendor: "a", ref: `d${gap}a`, ...lab, title: "Postdoctoral Researcher in Brain-Computer Interfaces", on: "2026-09-01", url: `${HOME}e/${gap}` }, { vendor: "b", ref: `d${gap}b`, ...lab, title: "Postdoctoral Researcher in Brain-Computer Interfaces", on: later, url: `${HOME}f/${gap}` }), String(gap)).toBeNull();
    }
  });

  test("a postdoc and a PhD place with the same words, and a lab named in both places differently, are two roles", () => {
    const title = "Position in the Collinger laboratory on brain-computer interface decoding";
    expect(pair({ vendor: "a", ref: "p1", ...lab, title, on: "2026-11-10", url: `${HOME}g/1` }, { vendor: "b", ref: "p2", ...lab, position: "PhD place", title, on: "2026-11-10", url: `${HOME}g/2` })).toBeNull();
    expect(pair({ vendor: "a", ref: "p3", ...lab, lab: "Collinger", title, on: "2026-11-10", url: `${HOME}g/3` }, { vendor: "b", ref: "p4", ...lab, lab: "Gaunt", title, on: "2026-11-10", url: `${HOME}g/4` })).toBeNull();
    expect(pair({ vendor: "a", ref: "p5", ...lab, position: "Faculty", title, on: "2026-11-10", url: `${HOME}g/5` }, { vendor: "b", ref: "p6", ...lab, position: "Staff", title, on: "2026-11-10", url: `${HOME}g/6` })).toBeNull();
  });

  test("the same number at another institution, a number that is too short and a page with no address of its own are two roles", () => {
    expect(pair({ vendor: "a", ref: "365079", employer: "Radboud University", title: "Postdoc one", on: "2026-11-10", url: `${HOME}h/1` }, { vendor: "b", ref: "x1", employer: "University of Oxford", title: "Postdoc two", on: "2026-11-10", url: `${HOME}h/2`, text: "Number 365079" })).toBeNull();
    expect(pair({ vendor: "a", ref: "12", employer: "University of Oxford", title: "Postdoc one", on: "2026-11-10", url: `${HOME}h/3` }, { vendor: "b", ref: "x2", employer: "University of Oxford", title: "Postdoc two", on: "2026-11-10", url: `${HOME}h/4`, text: "Room 12 and 12 places" })).toBeNull();
    expect(pair({ vendor: "a", ref: "x3", employer: "University of Oxford", title: "Postdoc one", on: "2026-11-10", url: "not an address" }, { vendor: "b", ref: "x4", employer: "University of Oxford", title: "Postdoc two", on: "2026-11-10", url: "not an address" })).toBeNull();
  });

  test("a number inside a longer number, and two titles that share only two words, are two roles", () => {
    expect(pair({ vendor: "a", ref: "365079", employer: "Radboud University", title: "Postdoc one", on: "2026-11-10", url: `${HOME}k/1` }, { vendor: "b", ref: "x5", employer: "Radboud University", title: "Postdoc two", on: "2026-11-10", url: `${HOME}k/2`, text: "Number 13650790 of the register" })).toBeNull();
    expect(pair({ vendor: "a", ref: "k3", ...lab, title: "Postdoc neuroprosthetics", on: "2026-11-10", url: `${HOME}k/3` }, { vendor: "b", ref: "k4", ...lab, title: "Postdoc neuroprosthetics", on: "2026-11-10", url: `${HOME}k/4` })).toBeNull();
  });

  test("a role is not the same as itself, and a company role is never merged", () => {
    const one = roleOf({ vendor: "a", ref: "z", employer: "Acme", title: "Postdoc in neural interfaces for speech", on: "2026-11-10", url: `${HOME}z` });
    expect(sameOpening(one, one)).toBeNull();
    const company = { ...one, id: "b:b:z", kind: "company" as const };
    const twin = { ...company, id: "c:c:z", slug: "other" };
    expect(sameOpening(company, twin)).toBeNull();
  });
});

describe("what a merged role shows", () => {
  const board = roleOf({ vendor: "jsonld", ref: "b1", employer: "Radboud University", title: "Postdoc Position in NeuroAI: Biologically Grounded Neural Networks", on: "2026-10-29", url: `${HOME}board/1`, text: "Board text.", deadline: "2026-12-01" });
  const bank = roleOf({ vendor: "jobbank", ref: "j1", employer: "Radboud University", title: "Postdoc Position in NeuroAI: Biologically Grounded Neural Networks", on: "2026-10-27", url: `${bankOrigin}/postdoc-neuroai/`, text: "Job Bank text.", deadline: "2026-12-15" });
  const own = roleOf({ vendor: "ru", ref: "r1", employer: "Radboud University", title: "Postdoc position in NeuroAI: biologically grounded neural networks", on: "2026-10-30", url: `${HOME}ru/neuroai`, text: "The university's own text." });

  test("one row, with the earliest day, the employer's own address and text, and the soonest deadline; the others are hidden and say why", () => {
    const merged = mergeRoles([board, bank, own], sourceRank);
    expect(merged.roles).toHaveLength(1);
    expect(merged.roles[0]).toMatchObject({ id: bank.id, listedOn: "2026-10-27", applyUrl: `${HOME}ru/neuroai`, deadline: "2026-12-01" });
    expect(JSON.stringify(merged.roles[0]?.description)).toContain("The university's own text.");
    expect(merged.hidden.map((entry) => entry.hidden.id).sort()).toEqual([board.id, own.id].sort());
    expect(merged.hidden.every((entry) => entry.into === bank.id && entry.reason === "title")).toBe(true);
  });

  test("a closed role and a role of a company are left as they are", () => {
    const closed = { ...own, closedOn: "2026-11-20" };
    const company = { ...board, id: "acme:greenhouse:1", kind: "company" as const };
    const merged = mergeRoles([bank, closed, company], sourceRank);
    expect(merged.roles).toHaveLength(3);
    expect(merged.hidden).toEqual([]);
  });

  test("the Job Bank is the last place to send a person, and a board comes before it", () => {
    expect([sourceRank(own), sourceRank(board), sourceRank(bank)]).toEqual([0, 1, 2]);
  });

  test("tracking is dropped from an address, and a page that is a different one is not", () => {
    expect(normalAddress(`${HOME.toUpperCase()}Job/1/?utm_source=x&id=5&fbclid=z#top`)).toBe("example.com/job/1?id=5");
    expect(normalAddress("https://example.com/job/1?id=6")).not.toBe(normalAddress("https://example.com/job/1?id=5"));
    expect(normalAddress("mailto:someone@example.com")).toBeNull();
    expect([...titleWords("Postdoctoral Researchers in the Neuroprosthetics Lab")].sort()).toEqual(["lab", "neuroprosthetic", "postdoc", "researcher"]);
  });
});

describe("the published document", () => {
  const DAY = "2026-11-28T06:00:00Z";
  let local: LocalDatabase;
  let db: Database;

  beforeAll(async () => {
    local = await openLocalDatabase("merge");
    db = local.db;
  }, 60000);

  afterAll(async () => {
    await local.dispose();
  });

  async function keep(organisation: string, role: Role): Promise<void> {
    await applyPlan(db, organisation, { outcome: "applied", writes: [{ role, misses: 0, missingSince: null, changeStamp: null }], events: [] });
  }

  test("an opening held in two sources is listed once, the sighting is kept and said once, and the next publication says nothing more", async () => {
    const bank = roleOf({ vendor: "jobbank", ref: "j1", employer: "Radboud University", title: "Postdoc Position in NeuroAI: Biologically Grounded Neural Networks", on: "2026-11-20", url: `${bankOrigin}/postdoc-neuroai/`, text: "Job Bank text." });
    const own = roleOf({ vendor: "jsonld", ref: "r1", employer: "Radboud University", title: "Postdoc position in NeuroAI: biologically grounded neural networks", on: "2026-11-22", url: `${HOME}ru/neuroai`, text: "Board text." });
    await keep("jobbank", bank);
    await keep("jsonld", own);
    const store = memoryStore();
    const first = await publishSnapshot(db, store, catalogue, DAY);
    expect(first).toMatchObject({ published: true, open: 1 });
    const rows = await db.prepare("SELECT hidden_id, role_id, reason FROM sightings").all();
    expect(rows.results).toEqual([{ hidden_id: own.id, role_id: bank.id, reason: "title" }]);
    await publishSnapshot(db, store, catalogue, "2026-11-28T06:05:00Z");
    expect((await listEvents(db, 200)).filter((event) => event.kind === "role.seen-again")).toHaveLength(1);
  }, 60000);

  test("a sighting that turns up earlier takes the place of the one shown, the one shown becomes a sighting, and only that is new", async () => {
    const earlier = roleOf({ vendor: "ru", ref: "r2", employer: "Radboud University", title: "Postdoc position in NeuroAI: biologically grounded neural networks", on: "2026-11-18", url: `${HOME}ru/neuroai-2`, text: "The university's own text." });
    await keep("ru", earlier);
    const store = memoryStore();
    await publishSnapshot(db, store, catalogue, "2026-11-28T07:00:00Z");
    const rows = await db.prepare("SELECT hidden_id, role_id FROM sightings ORDER BY hidden_id").all();
    expect(rows.results).toHaveLength(2);
    expect(rows.results.every((row) => typeof row === "object" && row !== null && "role_id" in row && row.role_id === earlier.id)).toBe(true);
    expect((await listEvents(db, 200)).filter((event) => event.kind === "role.seen-again")).toHaveLength(2);
  }, 60000);
});
