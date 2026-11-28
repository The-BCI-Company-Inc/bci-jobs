import { describe, expect, test } from "vitest";
import { type CatalogueEntry } from "../../src/core/catalogue.ts";
import { vendorOrigin } from "../../worker/adapters/vendor-hosts.ts";
import { type Posting } from "../../worker/adapters/types.ts";
import { RELEASE_AFTER_MILLISECONDS } from "../../worker/gate.ts";
import { planSource, type SourcePlan, type StoredRole } from "../../worker/lifecycle.ts";

const organisation: CatalogueEntry = { id: "acme", name: "Acme Neuro", country: "United States", segment: "Implants", site: null, admission: "company", kind: "company", window: "full", cadence: "frequent", modality: null, modalitySource: null, vendor: "greenhouse", token: "acme" };
const SCHEME = "https";
const ELSEWHERE = `${SCHEME}://elsewhere.invalid`;

function posting(index: number, change: Partial<Posting> = {}): Posting {
  return {
    sourceId: String(1000 + index),
    title: `Engineer ${index}`,
    place: "Austin, TX",
    remote: false,
    postedOn: "2026-11-20",
    employer: null,
    deadline: null,
    changeStamp: null,
    applyUrl: `${vendorOrigin("greenhouse", "acme")}/acme/jobs/${1000 + index}`,
    descriptionHtml: `<p>Text ${index}</p>`,
    pay: null,
    ...change,
  };
}

function feed(count: number): Posting[] {
  return Array.from({ length: count }, (_, index) => posting(index));
}

function kinds(plan: SourcePlan): string[] {
  return plan.events.map((event) => event.kind);
}

function after(plan: SourcePlan, previous: readonly StoredRole[]): StoredRole[] {
  const written = new Map(plan.writes.map((entry) => [entry.role.id, entry]));
  const untouched = previous.filter((entry) => !written.has(entry.role.id));
  return [...untouched, ...written.values()];
}

function run(stored: readonly StoredRole[], postings: readonly Posting[], now: string): { plan: SourcePlan; next: StoredRole[] } {
  const plan = planSource({ organisation, now, stored, takenSlugs: new Set(stored.map((entry) => entry.role.slug)), postings, labs: [] });
  return { plan, next: after(plan, stored) };
}

const T0 = "2026-11-28T06:00:00Z";
const T1 = "2026-11-28T06:30:00Z";
const T2 = "2026-11-28T07:00:00Z";
const T3 = "2026-11-28T07:30:00Z";

function openCount(stored: readonly StoredRole[]): number {
  return stored.filter((entry) => entry.role.closedOn === null).length;
}

describe("a role's life", () => {
  test("a first read makes every role first seen, with its own address, and closes nothing", () => {
    const { plan, next } = run([], feed(5), T0);
    expect(plan.outcome).toBe("applied");
    expect(kinds(plan)).toEqual(Array(5).fill("role.first-seen"));
    expect(new Set(next.map((entry) => entry.role.slug)).size).toBe(5);
    expect(openCount(next)).toBe(5);
  });

  test("a read that shows the same roles writes them as confirmed and records nothing", () => {
    const { next } = run([], feed(5), T0);
    const again = run(next, feed(5), T1);
    expect(again.plan.events).toEqual([]);
    expect(again.next.every((entry) => entry.role.confirmedOpenAt === T1)).toBe(true);
  });

  test("a changed title is a change event and moves the role's change time", () => {
    const { next } = run([], feed(3), T0);
    const changed = feed(3);
    changed[1] = posting(1, { title: "Principal Engineer 1" });
    const again = run(next, changed, T1);
    expect(kinds(again.plan)).toEqual(["role.changed"]);
    expect(again.next.find((entry) => entry.role.title === "Principal Engineer 1")?.role.updatedAt).toBe(T1);
  });

  test("a role missing once stays open and is counted; seen again, it is back to none, with no closing", () => {
    const { next } = run([], feed(10), T0);
    const gone = run(next, feed(10).slice(1), T1);
    expect(kinds(gone.plan)).toEqual(["role.missed"]);
    expect(gone.next.find((entry) => entry.misses === 1)?.role.closedOn).toBeNull();
    const back = run(gone.next, feed(10), T2);
    expect(back.plan.events).toEqual([]);
    expect(openCount(back.next)).toBe(10);
    expect(back.next.every((entry) => entry.misses === 0 && entry.missingSince === null)).toBe(true);
  });

  test("a role missing on two reads is closed on that day and its change time moves", () => {
    const { next } = run([], feed(10), T0);
    const one = run(next, feed(10).slice(1), T1);
    const two = run(one.next, feed(10).slice(1), T2);
    expect(kinds(two.plan)).toContain("role.closed");
    const closed = two.next.find((entry) => entry.role.closedOn !== null);
    expect(closed?.role.closedOn).toBe("2026-11-28");
    expect(closed?.role.updatedAt).toBe(T2);
    expect(openCount(two.next)).toBe(9);
  });

  test("a closed role that is listed again reopens", () => {
    const { next } = run([], feed(10), T0);
    const closed = run(run(next, feed(10).slice(1), T1).next, feed(10).slice(1), T2).next;
    const reopened = run(closed, feed(10), T3);
    expect(kinds(reopened.plan)).toEqual(["role.reopened"]);
    expect(openCount(reopened.next)).toBe(10);
  });

  test("a source may lose a fifth of its roles at once, exactly", () => {
    const { next } = run([], feed(10), T0);
    const one = run(next, feed(10).slice(2), T1);
    const two = run(one.next, feed(10).slice(2), T2);
    expect(two.plan.outcome).toBe("applied");
    expect(openCount(two.next)).toBe(8);
  });

  test("a small source may lose one role; the allowance is never less than one", () => {
    const { next } = run([], feed(3), T0);
    const one = run(next, feed(3).slice(1), T1);
    const two = run(one.next, feed(3).slice(1), T2);
    expect(two.plan.outcome).toBe("applied");
    expect(openCount(two.next)).toBe(2);
  });
});

describe("a bad run cannot close a source", () => {
  test("an empty feed from a source with roles closes none of them, however often it repeats", () => {
    const { next } = run([], feed(10), T0);
    const one = run(next, [], T1);
    const two = run(one.next, [], T2);
    expect(two.plan.outcome).toBe("held");
    expect(kinds(two.plan)).toContain("gate.held");
    expect(openCount(two.next)).toBe(10);
  });

  test("a half feed holds the closing of the missing half", () => {
    const { next } = run([], feed(10), T0);
    const one = run(next, feed(10).slice(0, 5), T1);
    const two = run(one.next, feed(10).slice(0, 5), T2);
    expect(two.plan.outcome).toBe("held");
    expect(openCount(two.next)).toBe(10);
  });

  test("a feed that names another company is refused whole: nothing is written", () => {
    const { next } = run([], feed(10), T0);
    const hijacked = feed(10).map((item) => ({ ...item, applyUrl: `${ELSEWHERE}/job` }));
    const plan = planSource({ organisation, now: T1, stored: next, takenSlugs: new Set(), postings: hijacked, labs: [] });
    expect(plan.outcome).toBe("refused");
    expect(plan.writes).toEqual([]);
    expect(kinds(plan)).toContain("source.refused");
  });

  test("one bad posting in ten is left out and recorded, and the other nine are read", () => {
    const mixed = feed(10);
    mixed[3] = posting(3, { applyUrl: `${ELSEWHERE}/job` });
    const { plan, next } = run([], mixed, T0);
    expect(plan.outcome).toBe("applied");
    expect(kinds(plan).filter((kind) => kind === "posting.refused")).toHaveLength(1);
    expect(openCount(next)).toBe(9);
  });

  test("a mass closing is held, then released once the roles have been missing for two days", () => {
    const { next } = run([], feed(10), T0);
    const one = run(next, feed(10).slice(4), T1);
    const two = run(one.next, feed(10).slice(4), T2);
    expect(two.plan.outcome).toBe("held");
    expect(openCount(two.next)).toBe(10);
    const later = new Date(Date.parse(T1) + RELEASE_AFTER_MILLISECONDS).toISOString();
    const released = run(two.next, feed(10).slice(4), later);
    expect(openCount(released.next)).toBe(6);
    expect(kinds(released.plan).filter((kind) => kind === "role.closed")).toHaveLength(4);
  });

  test("seen roles are still written while a closing is held", () => {
    const { next } = run([], feed(10), T0);
    const one = run(next, feed(10).slice(4), T1);
    const changed = feed(10).slice(4);
    changed[0] = posting(4, { title: "Renamed Engineer" });
    const two = run(one.next, changed, T2);
    expect(two.plan.outcome).toBe("held");
    expect(two.next.some((entry) => entry.role.title === "Renamed Engineer")).toBe(true);
  });
});

describe("what is not a role", () => {
  test("a talent pool, a general application and a future-opportunities entry are not roles", () => {
    const titles = ["Join our Talent Community", "General Application", "Future Opportunities at Acme", "TALENT POOL (PERMANENT POSITION) - Don't See Your Role? Tell Us", "Starfish General Application"];
    const { next } = run([], [...feed(3), ...titles.map((title, index) => posting(10 + index, { title }))], T0);
    expect(next.map((entry) => entry.role.title)).toEqual(["Engineer 0", "Engineer 1", "Engineer 2"]);
  });

  test("a role that turns into a talent pool entry is counted as gone", () => {
    const { next } = run([], feed(10), T0);
    const renamed = feed(10);
    renamed[0] = posting(0, { title: "General Application" });
    const one = run(next, renamed, T1);
    expect(one.next.find((entry) => entry.misses === 1)?.role.title).toBe("Engineer 0");
  });
});

describe("who is admitted", () => {
  const keywordOrganisation: CatalogueEntry = { ...organisation, admission: "keyword" };

  function runKeyword(stored: readonly StoredRole[], postings: readonly Posting[], now: string): StoredRole[] {
    const plan = planSource({ organisation: keywordOrganisation, now, stored, takenSlugs: new Set(), postings, labs: [] });
    return after(plan, stored);
  }

  test("a company organisation takes every role, whatever the title says", () => {
    const { next } = run([], [posting(1, { title: "Warehouse Operative", descriptionHtml: null })], T0);
    expect(next).toHaveLength(1);
  });

  test("a keyword organisation takes a role whose title or text names the field, and leaves the rest", () => {
    const next = runKeyword([], [posting(1, { title: "Neuroscience Research Fellow", descriptionHtml: null }), posting(2, { title: "Lecturer in Law", descriptionHtml: "<p>Contracts.</p>" }), posting(3, { title: "Research Engineer", descriptionHtml: "<p>Build brain-computer interfaces.</p>" })], T0);
    expect(next.map((entry) => entry.role.title).sort()).toEqual(["Neuroscience Research Fellow", "Research Engineer"]);
  });

  test("a keyword organisation's held role whose text was not fetched this run is not dropped", () => {
    const held = runKeyword([], [posting(1, { title: "Engineer", descriptionHtml: "<p>Neural implants.</p>" })], T0);
    const again = runKeyword(held, [posting(1, { title: "Engineer", descriptionHtml: null })], T1);
    expect(again.find((entry) => entry.role.id.endsWith(":1001"))?.misses).toBe(0);
  });
});

describe("addresses", () => {
  test("two postings with the same title in one read get two addresses", () => {
    const same = [posting(1, { title: "Engineer" }), posting(2, { title: "Engineer" })];
    const { next } = run([], same, T0);
    expect(new Set(next.map((entry) => entry.role.slug)).size).toBe(2);
  });
});
