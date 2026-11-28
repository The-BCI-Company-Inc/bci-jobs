import { describe, expect, test } from "vitest";
import {
  EMPTY_STATE,
  PAGE_SIZE,
  countOption,
  facetOptions,
  filterRoles,
  indexRoles,
  pageCount,
  pageSlice,
  searchTerms,
  selectionOf,
  toggleChoice,
  type FilterState,
} from "../../src/core/filter.ts";
import { type ListedRole } from "../../src/core/role.ts";
import { FILTER_MILLISECONDS, ROLE_COUNT_FOR_SIZE } from "../../workshop/budget.ts";
import { syntheticRoles } from "../../workshop/synthetic.ts";
import { listedRole } from "../../src/core/role.ts";

function role(id: string, over: Partial<ListedRole>): ListedRole {
  return {
    id,
    slug: `role-${id}`,
    title: "Engineer",
    employer: "Acme",
    lab: null,
    places: ["Austin, TX"],
    remote: false,
    fn: "Hardware & engineering",
    level: "Not stated",
    modality: "Intracortical",
    listedOn: "2026-11-20",
    ...over,
  };
}

const roles: ListedRole[] = [
  role("1", { title: "Neural Signal Engineer", employer: "Neuralink", modality: "Intracortical", fn: "Software, data & ML", listedOn: "2026-11-25" }),
  role("2", { title: "Implant Technician", employer: "Neuralink", modality: "Intracortical", listedOn: "2026-11-24" }),
  role("3", { title: "Cortical Array Scientist", employer: "Echo", modality: "ECoG", fn: "Research & science", listedOn: "2026-11-24" }),
  role("4", { title: "Headset Engineer", employer: "Kandu", modality: "EEG", places: [], remote: true, listedOn: "2026-10-01" }),
  role("5", { title: "Smart Wearable Engineer", employer: "Kandu", modality: "EEG", places: ["Zürich"], listedOn: "2026-11-27" }),
];
const index = indexRoles(roles, "2026-11-28");
const ids = (state: FilterState): string[] => filterRoles(index, state).map((row) => row.role.id);

describe("filtering", () => {
  test("rows come newest first, ties in the order given", () => {
    expect(ids(EMPTY_STATE)).toEqual(["5", "1", "2", "3", "4"]);
  });

  test("oldest first reverses the list", () => {
    expect(ids({ ...EMPTY_STATE, sort: "old" })).toEqual(["4", "3", "2", "1", "5"]);
  });

  test("every search word must appear, in the title, employer, lab, place or function", () => {
    expect(ids({ ...EMPTY_STATE, query: "neuralink signal" })).toEqual(["1"]);
    expect(ids({ ...EMPTY_STATE, query: "art" })).toEqual(["5"]);
    expect(ids({ ...EMPTY_STATE, query: "  NEURALINK  " })).toEqual(["1", "2"]);
    expect(ids({ ...EMPTY_STATE, query: "austin" })).toEqual(["1", "2", "3"]);
    expect(ids({ ...EMPTY_STATE, query: "remote" })).toEqual(["4"]);
    expect(searchTerms("  a  B ")).toEqual(["a", "b"]);
  });

  test("within a group a role needs any chosen option, across groups it needs every group", () => {
    const either = [{ facet: "mod" as const, key: "Intracortical" }, { facet: "mod" as const, key: "ECoG" }];
    expect(ids({ ...EMPTY_STATE, choices: either })).toEqual(["1", "2", "3"]);
    expect(ids({ ...EMPTY_STATE, choices: [...either, { facet: "fn", key: "Research & science" }] })).toEqual(["3"]);
  });

  test("a place is its country, its own name, or Remote", () => {
    expect(ids({ ...EMPTY_STATE, choices: [{ facet: "place", key: "c:United States" }] })).toEqual(["1", "2", "3"]);
    expect(ids({ ...EMPTY_STATE, choices: [{ facet: "place", key: "p:Zürich" }] })).toEqual(["5"]);
    expect(ids({ ...EMPTY_STATE, choices: [{ facet: "place", key: "r:Remote" }] })).toEqual(["4"]);
  });

  test("posted windows count days back from today, and choosing one replaces the last", () => {
    expect(ids({ ...EMPTY_STATE, choices: [{ facet: "posted", key: "Last 7 days" }] })).toEqual(["5", "1", "2", "3"]);
    expect(ids({ ...EMPTY_STATE, choices: [{ facet: "posted", key: "Today" }] })).toEqual([]);
    const replaced = toggleChoice([{ facet: "posted", key: "Today" }], { facet: "posted", key: "Last 30 days" }, true);
    expect(replaced).toEqual([{ facet: "posted", key: "Last 30 days" }]);
  });

  test("a posted window includes its last day and nothing older", () => {
    const edge = indexRoles([role("a", { listedOn: "2026-11-21" }), role("b", { listedOn: "2026-11-20" }), role("c", { listedOn: "2026-11-28" })], "2026-11-28");
    const within = (key: string): string[] => filterRoles(edge, { ...EMPTY_STATE, choices: [{ facet: "posted", key }] }).map((row) => row.role.id);
    expect(within("Today")).toEqual(["c"]);
    expect(within("Last 7 days")).toEqual(["c", "a"]);
  });

  test("toggling off removes only that choice", () => {
    const both = [{ facet: "mod" as const, key: "EEG" }, { facet: "fn" as const, key: "Hardware & engineering" }];
    expect(toggleChoice(both, { facet: "mod", key: "EEG" }, false)).toEqual([{ facet: "fn", key: "Hardware & engineering" }]);
  });
});

describe("counts beside each option", () => {
  const count = (state: FilterState, facet: Parameters<typeof countOption>[3], key: string): number =>
    countOption(index, selectionOf(state.choices), searchTerms(state.query), facet, key);

  test("with nothing chosen an option counts every role that has it", () => {
    expect(count(EMPTY_STATE, "mod", "Intracortical")).toBe(2);
    expect(count(EMPTY_STATE, "mod", "EEG")).toBe(2);
  });

  test("choosing an option does not zero its sisters: a group ignores its own choices", () => {
    const state = { ...EMPTY_STATE, choices: [{ facet: "mod" as const, key: "Intracortical" }] };
    expect(count(state, "mod", "ECoG")).toBe(1);
    expect(count(state, "mod", "Intracortical")).toBe(2);
  });

  test("other groups' choices and the search do narrow a count", () => {
    const state = { ...EMPTY_STATE, query: "neuralink", choices: [{ facet: "fn" as const, key: "Software, data & ML" }] };
    expect(count(state, "mod", "Intracortical")).toBe(1);
    expect(count(state, "mod", "ECoG")).toBe(0);
    expect(count(state, "fn", "Hardware & engineering")).toBe(1);
  });

  test("option lists keep the fixed order and show the most common employers first", () => {
    expect(facetOptions(index, "mod").all.slice(0, 3)).toEqual(["Intracortical", "Endovascular", "ECoG"]);
    expect(facetOptions(index, "emp").base[0]).toBe("Kandu");
    expect(facetOptions(index, "place").base[0]).toBe("r:Remote");
  });
});

describe("pages", () => {
  const many = Array.from({ length: 53 }, (_, position) => position);

  test("25 to a page", () => {
    expect(PAGE_SIZE).toBe(25);
    expect(pageCount(53)).toBe(3);
    expect(pageSlice(many, 3)).toEqual([50, 51, 52]);
    expect(pageSlice(many, 99)).toEqual([50, 51, 52]);
    expect(pageSlice(many, 0)).toHaveLength(25);
    expect(pageCount(0)).toBe(1);
  });
});

describe("speed at the size the site promises", () => {
  const big = indexRoles(syntheticRoles(ROLE_COUNT_FOR_SIZE).map(listedRole), "2026-11-28");

  test("search, every filter and every count together run in under the budget, the best of five runs, so a busy machine does not fail it", () => {
    const state: FilterState = {
      ...EMPTY_STATE,
      query: "engineer",
      choices: [{ facet: "mod", key: "EEG" }, { facet: "mod", key: "ECoG" }, { facet: "fn", key: "Hardware & engineering" }, { facet: "place", key: "c:United States" }],
    };
    const selection = selectionOf(state.choices);
    const terms = searchTerms(state.query);
    const timings: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const started = performance.now();
      filterRoles(big, state);
      for (const facet of ["mod", "fn", "lvl", "emp", "place", "posted"] as const) {
        for (const key of facetOptions(big, facet).base) {
          countOption(big, selection, terms, facet, key);
        }
      }
      timings.push(performance.now() - started);
    }
    expect(Math.min(...timings)).toBeLessThan(FILTER_MILLISECONDS);
  });
});
