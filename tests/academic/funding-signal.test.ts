import { describe, expect, test } from "vitest";
import { MIN_AWARDED_LABS, fundingSignal, parseAwardStarts, parseLabsCsv, postingDaysOf, type AwardStart, type Posting } from "../../src/core/funding-signal.ts";
import { labsCsv, type Lab } from "../../src/core/registry.ts";
import { PUBLIC_EVENT_PREFIXES } from "../../worker/datasets.ts";

function lab(person: string, institution: string): Lab {
  return { person, institution, country: "US", rule: "A", papers: 3, awards: 0, latest: null };
}

function posting(employer: string, title: string, listedOn: string): Posting {
  return { employer, title, lab: null, listedOn };
}

describe("the award starts are kept as events anyone can read", () => {
  test("they are in the public events", () => {
    expect(PUBLIC_EVENT_PREFIXES).toContain("award.");
  });

  test("only the lines of award starts are read, and a start without a person or a day is refused", () => {
    const text = [
      JSON.stringify({ at: "2026-12-02T05:00:00Z", kind: "registry.refreshed", role: null, detail: {} }),
      JSON.stringify({ at: "2026-12-02T05:00:00Z", kind: "award.started", role: null, detail: { person: "Kozai T", institution: "University of Pittsburgh", started: "2026-12-01" } }),
      "",
    ].join("\n");
    expect(parseAwardStarts(text)).toEqual([{ person: "Kozai T", institution: "University of Pittsburgh", started: "2026-12-01" }]);
    expect(() => parseAwardStarts(JSON.stringify({ kind: "award.started", detail: { person: "A B" } }))).toThrow("award.started");
    expect(() => parseAwardStarts(JSON.stringify({ kind: "award.started", detail: { person: "A B", institution: "X", started: "soon" } }))).toThrow("not text");
  });

  test("the labs file is read back as it is written, with a name that holds a comma", () => {
    const labs = [lab("Smith J", "University of California, San Francisco"), { ...lab("Chen L", "Tsinghua University"), rule: "A+B" as const, awards: 2, latest: "2026-10-03" }];
    expect(parseLabsCsv(labsCsv(labs))).toEqual(labs);
    expect(() => parseLabsCsv("person,institution\nA B,X,US,Z,1,1,")).toThrow("A, B or A+B");
  });
});

describe("what a posting says about a lab", () => {
  const smith = lab("Smith J", "University of Leeds");

  test("a posting names the lab when it is at its institution and names its investigator, and not otherwise", () => {
    expect(postingDaysOf(smith, [posting("University of Leeds", "Postdoc in the Smith lab", "2027-01-10")])).toEqual(["2027-01-10"]);
    expect(postingDaysOf(smith, [posting("University of Oxford", "Postdoc in the Smith lab", "2027-01-10")])).toEqual([]);
    expect(postingDaysOf(smith, [posting("University of Leeds", "Postdoc in the Smithson lab", "2027-01-10")])).toEqual([]);
    expect(postingDaysOf(lab("Li J", "University of Leeds"), [posting("University of Leeds", "Postdoc in the Li lab", "2027-01-10")])).toEqual([]);
  });
});

describe("the share of labs with a new award that post within 180 days, against labs without one", () => {
  const from = "2026-12-01";
  const labs = ["Aiken", "Bishop", "Carter", "Dalton", "Ellis", "Foster", "Garner", "Hughes"].map((name) => lab(`${name} A`, "University of Leeds"));
  const named = (name: string, day: string): Posting => posting("University of Leeds", `Postdoc in the ${name} lab`, day);

  test("three of four awarded labs post in time, one posts after, and one of four labs without an award posts: the shares are 3 of 4 and 1 of 3, the lab whose award is too young is not counted", () => {
    const awards: AwardStart[] = [
      { person: "A Aiken", institution: "University of Leeds", started: "2026-12-10" },
      { person: "A Bishop", institution: "University of Leeds", started: "2026-12-20" },
      { person: "A Carter", institution: "University of Leeds", started: "2027-01-05" },
      { person: "A Dalton", institution: "University of Leeds", started: "2027-01-05" },
      { person: "A Ellis", institution: "University of Leeds", started: "2027-12-30" },
    ];
    const postings = [named("Aiken", "2027-02-01"), named("Bishop", "2027-06-01"), named("Carter", "2027-07-04"), named("Dalton", "2027-07-05"), named("Ellis", "2027-12-31"), named("Foster", "2027-01-15"), named("Garner", "2027-06-30")];
    const result = fundingSignal(labs, awards, postings, from, "2028-01-02");
    expect(result.awarded).toEqual({ labs: 5, counted: 4, posted: 3 });
    expect(result.others).toEqual({ labs: 3, counted: 3, posted: 1 });
    expect(result.shareAwarded).toBe(0.75);
    expect(result.shareOthers).toBeCloseTo(1 / 3, 5);
  });

  test("an award read twice counts once, from its earliest day, and a posting before the start does not count", () => {
    const awards: AwardStart[] = [
      { person: "A Aiken", institution: "University of Leeds", started: "2026-12-20" },
      { person: "Aiken A", institution: "University of Leeds", started: "2026-12-10" },
    ];
    const result = fundingSignal(labs, awards, [named("Aiken", "2026-12-05")], from, "2027-12-02");
    expect(result.awarded).toEqual({ labs: 1, counted: 1, posted: 0 });
    const later = fundingSignal(labs, awards, [named("Aiken", "2026-12-11")], from, "2027-12-02");
    expect(later.awarded.posted).toBe(1);
  });

  test("an award to someone at another institution is not an award to a registry lab", () => {
    const result = fundingSignal(labs, [{ person: "A Aiken", institution: "University of Oxford", started: "2026-12-10" }], [], from, "2027-12-02");
    expect(result.awarded.labs).toBe(0);
  });

  test("it is not answerable until a year and enough labs have been kept, and says which is missing", () => {
    const young = fundingSignal(labs, [], [], from, "2027-05-01");
    expect(young.answerable).toBe(false);
    expect(young.reason).toContain("of 365 days");
    expect(young.shareAwarded).toBeNull();
    expect(fundingSignal(labs, [], [], from, "2027-03-01").others.counted).toBe(0);
    const many = Array.from({ length: 30 }, (_, index) => lab(`Person${String.fromCharCode(65 + (index % 26))}${index} X`, "University of Leeds"));
    const manyAwards = many.slice(0, MIN_AWARDED_LABS).map((entry): AwardStart => ({ person: entry.person, institution: "University of Leeds", started: "2026-12-10" }));
    const enough = fundingSignal(many, manyAwards, [], from, "2027-12-02");
    expect(enough.answerable).toBe(true);
    expect(fundingSignal(many, manyAwards, [], from, "2027-07-01").answerable).toBe(false);
    const few = fundingSignal(many, manyAwards.slice(0, 5), [], from, "2027-12-02");
    expect(few.answerable).toBe(false);
    expect(few.reason).toContain("20 are needed");
  });
});
