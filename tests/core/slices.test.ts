import { describe, expect, test } from "vitest";
import { sitemapXml } from "../../src/core/files.ts";
import { MAX_SLICES_PER_KIND, MIN_SLICE_ROLES, isSliceAddress, sliceAddress, sliceDescription, sliceIntro, slicesOf } from "../../src/core/slices.ts";
import { NOT_STATED, type Role } from "../../src/core/role.ts";

let counter = 0;
function role(over: Partial<Role>): Role {
  counter += 1;
  return {
    id: `r${counter}`,
    slug: `role-${counter}`,
    title: `Role ${counter}`,
    employer: "Acme Neuro",
    lab: null,
    places: ["Austin, TX"],
    remote: false,
    fn: "Hardware & engineering",
    level: NOT_STATED,
    pay: null,
    modality: "EEG",
    modalityBasis: "title",
    listedOn: "2026-11-20",
    confirmedOpenAt: "2026-11-28T06:02:00Z",
    updatedAt: "2026-11-20T00:00:00Z",
    closedOn: null,
    foundAt: null,
    applyUrl: "https://example.com/jobs/x",
    description: [],
    drawn: false,
    kind: "company",
    position: null,
    deadline: null,
    ...over,
  };
}

const many = (count: number, over: Partial<Role>): Role[] => Array.from({ length: count }, () => role(over));

describe("which slices exist", () => {
  test("a modality, a place and an employer with enough open roles each get a page", () => {
    const slices = slicesOf(many(MIN_SLICE_ROLES, {}));
    expect(slices.map((slice) => [slice.kind, slice.slug, slice.path])).toEqual([
      ["modality", "eeg", "/jobs/modality/eeg/"],
      ["place", "austin-tx", "/jobs/place/austin-tx/"],
      ["employer", "acme-neuro", "/jobs/employer/acme-neuro/"],
    ]);
  });

  test("a heading says what the roles are, never that they are brain-computer interface jobs: the roles are the employers' own", () => {
    expect(slicesOf(many(MIN_SLICE_ROLES, {})).map((slice) => slice.heading)).toEqual([
      `EEG jobs at neurotech employers (${MIN_SLICE_ROLES} open)`,
      `Neurotech jobs in Austin, TX (${MIN_SLICE_ROLES} open)`,
      `Acme Neuro jobs (${MIN_SLICE_ROLES} open)`,
    ]);
  });

  test("one role fewer than the minimum, a closed role and a drawn role make no page", () => {
    expect(slicesOf(many(MIN_SLICE_ROLES - 1, {}))).toEqual([]);
    expect(slicesOf([...many(MIN_SLICE_ROLES - 1, {}), role({ closedOn: "2026-11-24" }), role({ drawn: true })])).toEqual([]);
  });

  test("an unstated modality and a place the program cannot read are never a slice", () => {
    expect(slicesOf(many(MIN_SLICE_ROLES, { modality: NOT_STATED, places: ["Midwest"] })).map((slice) => slice.kind)).toEqual(["employer"]);
  });

  test("a kind never has more than the cap, biggest first", () => {
    const employers = Array.from({ length: MAX_SLICES_PER_KIND + 2 }, (_, position) => many(MIN_SLICE_ROLES + position, { employer: `Employer ${position}`, modality: NOT_STATED, places: [] })).flat();
    const slices = slicesOf(employers);
    expect(slices).toHaveLength(MAX_SLICES_PER_KIND);
    expect(slices[0]?.label).toBe(`Employer ${MAX_SLICES_PER_KIND + 1}`);
  });

  test("a role in two places counts in both, once each", () => {
    const slices = slicesOf(many(MIN_SLICE_ROLES, { places: ["Austin, TX", "Boston MA"] }));
    expect(slices.filter((slice) => slice.kind === "place").map((slice) => [slice.slug, slice.roles.length])).toEqual([["austin-tx", 5], ["boston-ma", 5]]);
  });

  test("a slice address is exactly /jobs/<kind>/<slug>/", () => {
    expect(isSliceAddress(sliceAddress("modality", "eeg"))).toBe(true);
    for (const wrong of ["/jobs/", "/jobs/eeg/", "/jobs/modality/EEG/", "/jobs/modality/eeg", "/jobs/other/eeg/", "/jobs/modality/eeg/x/", "/role/eeg/"]) {
      expect(isSliceAddress(wrong), wrong).toBe(false);
    }
  });
});

describe("what a slice page says is counted from the data", () => {
  const roles = [
    ...many(3, { employer: "Alpha", listedOn: "2026-11-27" }),
    ...many(2, { employer: "Beta", listedOn: "2026-11-01" }),
  ];
  const slice = slicesOf(roles).find((entry) => entry.kind === "modality");

  test("the counts, the leading employers, the newest date and the median age", () => {
    expect(slice).toBeDefined();
    if (slice === undefined) {
      return;
    }
    expect(sliceIntro(slice, "2026-11-28")).toBe("5 open roles in EEG brain computer interfaces, at 2 employers. Alpha has the most (3), then Beta (2). The newest was listed Nov 27; the median role was listed 1 day ago.");
  });

  test("the description fits the limit even when the label needs escaping", () => {
    const long = many(MIN_SLICE_ROLES, { modality: "Ultrasound & molecular", employer: "An Employer With A Rather Long Name & Partners & More Words To Push It Over" });
    for (const entry of slicesOf(long)) {
      expect(sliceDescription(entry, "2026-11-28").replace(/&/g, "&amp;").length).toBeLessThanOrEqual(200);
    }
  });

  test("the last change is the newest update among its roles, and the sitemap says so", () => {
    const changed = [...many(MIN_SLICE_ROLES - 1, {}), role({ updatedAt: "2026-11-27T10:00:00Z" })];
    const found = slicesOf(changed)[0];
    expect(found?.lastmod).toBe("2026-11-27T10:00:00Z");
    expect(sitemapXml(changed)).toContain("<loc>https://bci.jobs/jobs/modality/eeg/</loc><lastmod>2026-11-27T10:00:00Z</lastmod>");
  });
});
