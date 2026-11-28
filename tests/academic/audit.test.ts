import { describe, expect, test } from "vitest";
import { absoluteUrl } from "../../src/core/address.ts";
import captureFile from "../../fixtures/academic/audit-gold.json";
import { audit, chapman, isTheOpening, parseCapture, type Captured, type Listed } from "../../src/core/audit.ts";

const capture = parseCapture(captureFile);

function copyOf(entry: Captured): Listed {
  return { employer: entry.institution, title: entry.title, lab: entry.lab, foundOn: entry.firstPublic ?? "2026-11-28" };
}

const PAGE = `${absoluteUrl("/").replace(/\/$/, "").split("//")[0]}//www.example.org/page`;

const postdoc: Captured = { id: "T1", kind: "postdoc", title: "Postdoctoral Fellow, speech decoding with an intracranial interface", institution: "Northwestern University", lab: "Slutzky", strict: true, firstPublic: "2026-11-04", addresses: [`${PAGE}/slutzky`] };

describe("the first capture", () => {
  test("is the study's 83 openings, 51 of them strict and 64 with the day they were first public", () => {
    expect(capture).toHaveLength(83);
    expect(capture.filter((entry) => entry.strict)).toHaveLength(51);
    expect(capture.filter((entry) => entry.firstPublic !== null)).toHaveLength(64);
  });

  test("audited against a listing that equals it, every opening is found with no days between, and against an empty listing none is", () => {
    const same = audit(capture, capture.map(copyOf));
    expect(same).toMatchObject({ recall: 1, recallStrict: 1, medianLeadDays: 0, missed: [] });
    const empty = audit(capture, []);
    expect(empty).toMatchObject({ recall: 0, recallStrict: 0, medianLeadDays: null, estimate: null });
    expect(empty.missed).toHaveLength(83);
  });

  test("audited against half of itself, the recall is the half that is listed, and the days are counted from first public to first found", () => {
    const half = capture.filter((_, index) => index % 2 === 0).map((entry) => ({ ...copyOf(entry), foundOn: entry.firstPublic === null ? "2026-11-28" : addDays(entry.firstPublic, 3) }));
    const result = audit(capture, half);
    expect(result.matched).toBe(42);
    expect(result.recall).toBeCloseTo(42 / 83, 5);
    expect(result.medianLeadDays).toBe(3);
    expect(result.leadDays.every((days) => days === 3)).toBe(true);
  });

  test("the median of an even number of days is the middle of the two, and strict openings are counted apart", () => {
    const other: Captured = { ...postdoc, id: "T2", title: "Faculty search in robotics", lab: null, strict: false, firstPublic: "2026-11-01" };
    const third: Captured = { ...postdoc, id: "T3", institution: "University of Houston", title: "Staff engineer for amplifier design", lab: null, firstPublic: "2026-11-01" };
    const result = audit([postdoc, other, third], [{ ...copyOf(postdoc), foundOn: "2026-11-05" }, { ...copyOf(other), foundOn: "2026-11-05" }]);
    expect(result).toMatchObject({ medianLeadDays: 2.5, matched: 2, matchedStrict: 1, strict: 2, missed: ["T3"] });
    expect(result.recallStrict).toBe(0.5);
  });

  test("an opening listed twice counts once, and the earliest day it was found is the one counted", () => {
    const result = audit([postdoc], [{ ...copyOf(postdoc), foundOn: "2026-11-20" }, { ...copyOf(postdoc), foundOn: "2026-11-09" }]);
    expect(result).toMatchObject({ matched: 1, recall: 1, leadDays: [5] });
  });
});

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

describe("what is the same opening", () => {
  const listed: Listed = { employer: "Northwestern University", title: "Open positions: Slutzky Lab", lab: "Slutzky Lab", foundOn: "2026-11-10" };

  test("the same institution and the lab's principal investigator named in the listing", () => {
    expect(isTheOpening(postdoc, listed)).toBe(true);
  });

  test("a role at another institution is not, whatever its title says, and neither is one at the same institution about something else", () => {
    expect(isTheOpening(postdoc, { ...listed, employer: "University of Michigan" })).toBe(false);
    expect(isTheOpening(postdoc, { employer: "Northwestern University", title: "Facilities coordinator for the machine shop", lab: null, foundOn: "2026-11-10" })).toBe(false);
  });

  test("the same institution and most of the title is the same opening when no lab is named", () => {
    expect(isTheOpening({ ...postdoc, lab: null }, { employer: "Northwestern University", title: "Postdoctoral fellow in speech decoding, intracranial interface", lab: null, foundOn: "2026-11-10" })).toBe(true);
    expect(isTheOpening({ ...postdoc, lab: null }, { employer: "Northwestern University", title: "Postdoctoral fellow in epilepsy genetics", lab: null, foundOn: "2026-11-10" })).toBe(false);
  });

  test("one word in common is not enough, and a principal investigator in brackets after the lab's name is the one that counts", () => {
    expect(isTheOpening({ ...postdoc, lab: null, title: "Postdoc" }, { employer: "Northwestern University", title: "Postdoc", lab: null, foundOn: "2026-11-10" })).toBe(false);
    const rehab: Captured = { ...postdoc, lab: "Rehab Neural Engineering Labs (Collinger)", title: "Post-doc position development of robust interfaces" };
    expect(isTheOpening(rehab, { employer: "Northwestern University", title: "Open positions: Collinger Lab", lab: null, foundOn: "2026-11-10" })).toBe(true);
  });

  test("a lab known by a name that is not a surname is the same when the listing carries the name, and a bracket of several words must all be there", () => {
    const named: Captured = { ...postdoc, lab: "BrainGate (Hochberg)", title: "Clinical neurotechnology research assistant" };
    expect(isTheOpening(named, { employer: "Northwestern University", title: "Open positions: BrainGate", lab: "BrainGate", foundOn: "2026-11-10" })).toBe(true);
    const group: Captured = { ...postdoc, lab: "Vuckovic (BCI group)", title: "PhD projects in BCI" };
    expect(isTheOpening(group, { employer: "Northwestern University", title: "Open positions: Biomedical Engineering BCI group", lab: null, foundOn: "2026-11-10" })).toBe(true);
    expect(isTheOpening(group, { employer: "Northwestern University", title: "Open positions: Biomedical Engineering group", lab: null, foundOn: "2026-11-10" })).toBe(false);
  });

  test("the address of the opening is enough, whatever it is called, and a different address does not make a different institution the same", () => {
    const elsewhere: Listed = { employer: "University of Michigan", title: "Anything", lab: null, foundOn: "2026-11-10", address: `${PAGE}/slutzky/` };
    expect(isTheOpening(postdoc, elsewhere)).toBe(true);
    expect(isTheOpening(postdoc, { ...elsewhere, address: `${PAGE}/other` })).toBe(false);
  });

  test("a lab given only as a department is not mistaken for a principal investigator", () => {
    const department: Captured = { ...postdoc, lab: "School of Biomedical Engineering", title: "Neural engineering postdoc" };
    expect(isTheOpening(department, { employer: "Northwestern University", title: "School newsletter editor", lab: null, foundOn: "2026-11-10" })).toBe(false);
  });
});

describe("how much exists that neither side holds", () => {
  test("two captures of 20 and 30 that share 10 say about 58, with a range that cannot be less than the union", () => {
    const estimate = chapman(20, 30, 10);
    expect(estimate?.total).toBe(58);
    expect(estimate?.low).toBeGreaterThanOrEqual(40);
    expect(estimate?.high).toBeGreaterThan(58);
  });

  test("when few are in both the range is wide but never below what the two captures hold between them", () => {
    const estimate = chapman(20, 30, 1);
    expect(estimate?.total).toBe(325);
    expect(estimate?.low).toBe(49);
  });

  test("with nothing in both there is no estimate", () => {
    expect(chapman(20, 30, 0)).toBeNull();
  });

  test("a capture that is empty is refused", () => {
    expect(() => audit([], [])).toThrow("at least one opening");
  });
});
