import { daysBetween } from "./dates.ts";
import { countryOf, placeKeys } from "./places.ts";
import { NOT_STATED, type ListedRole } from "./role.ts";

export type FacetId = "mod" | "fn" | "lvl" | "emp" | "place" | "posted";

export const FACET_IDS: readonly FacetId[] = ["mod", "fn", "lvl", "emp", "place", "posted"];

export interface Choice {
  readonly facet: FacetId;
  readonly key: string;
}

export type SortOrder = "new" | "old";

export interface FilterState {
  readonly query: string;
  readonly sort: SortOrder;
  readonly page: number;
  readonly choices: readonly Choice[];
}

export interface IndexedRole {
  readonly role: ListedRole;
  readonly haystack: string;
  readonly placeKeys: readonly string[];
  readonly daysOld: number;
}

export type Selection = Readonly<Record<FacetId, ReadonlySet<string>>>;

export const EMPTY_STATE: FilterState = { query: "", sort: "new", page: 1, choices: [] };

export const POSTED_WINDOWS: Readonly<Record<string, number>> = { Today: 0, "Last 7 days": 7, "Last 30 days": 30 };

export const PAGE_SIZE = 25;

export function indexRoles(roles: readonly ListedRole[], today: string): IndexedRole[] {
  return roles
    .map((role, position) => ({ role, position }))
    .sort((a, b) => (a.role.listedOn < b.role.listedOn ? 1 : a.role.listedOn > b.role.listedOn ? -1 : a.position - b.position))
    .map(({ role }) => ({
      role,
      haystack: [role.title, role.employer, role.lab ?? "", role.places.join(" "), role.remote ? "remote" : "", role.fn].join(" ").toLowerCase(),
      placeKeys: placeKeys(role),
      daysOld: daysBetween(role.listedOn, today),
    }));
}

export function selectionOf(choices: readonly Choice[]): Selection {
  const sets: Record<FacetId, Set<string>> = { mod: new Set(), fn: new Set(), lvl: new Set(), emp: new Set(), place: new Set(), posted: new Set() };
  for (const choice of choices) {
    sets[choice.facet].add(choice.key);
  }
  return sets;
}

export function searchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter((term) => term !== "");
}

export function has(indexed: IndexedRole, facet: FacetId, key: string): boolean {
  switch (facet) {
    case "place":
      return indexed.placeKeys.includes(key);
    case "posted":
      return indexed.daysOld <= (POSTED_WINDOWS[key] ?? -1);
    case "mod":
      return indexed.role.modality === key;
    case "fn":
      return indexed.role.fn === key;
    case "lvl":
      return indexed.role.level === key;
    case "emp":
      return indexed.role.employer === key;
  }
}

export function matches(indexed: IndexedRole, selection: Selection, terms: readonly string[], skip: FacetId | null): boolean {
  if (terms.length > 0 && !terms.every((term) => indexed.haystack.includes(term))) {
    return false;
  }
  for (const facet of FACET_IDS) {
    if (facet === skip) {
      continue;
    }
    const chosen = selection[facet];
    if (chosen.size > 0 && ![...chosen].some((key) => has(indexed, facet, key))) {
      return false;
    }
  }
  return true;
}

export function countOption(index: readonly IndexedRole[], selection: Selection, terms: readonly string[], facet: FacetId, key: string): number {
  let count = 0;
  for (const indexed of index) {
    if (matches(indexed, selection, terms, facet) && has(indexed, facet, key)) {
      count += 1;
    }
  }
  return count;
}

export function filterRoles(index: readonly IndexedRole[], state: FilterState): IndexedRole[] {
  const selection = selectionOf(state.choices);
  const terms = searchTerms(state.query);
  const found = index.filter((indexed) => matches(indexed, selection, terms, null));
  return state.sort === "old" ? found.reverse() : found;
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

export function clampPage(page: number, total: number): number {
  return Math.min(Math.max(1, page), pageCount(total));
}

export function pageSlice<T>(items: readonly T[], page: number): T[] {
  const from = (clampPage(page, items.length) - 1) * PAGE_SIZE;
  return items.slice(from, from + PAGE_SIZE);
}

export function toggleChoice(choices: readonly Choice[], choice: Choice, on: boolean): Choice[] {
  const without = choices.filter((existing) => !(existing.facet === choice.facet && existing.key === choice.key));
  if (!on) {
    return without;
  }
  const replaced = choice.facet === "posted" ? without.filter((existing) => existing.facet !== "posted") : without;
  return [...replaced, choice];
}

export function isFiltering(state: FilterState): boolean {
  return state.choices.length > 0 || searchTerms(state.query).length > 0;
}

const MODALITY_ORDER = ["Intracortical", "Endovascular", "ECoG", "EEG", "Ultrasound & molecular", NOT_STATED];
const FUNCTION_ORDER = ["Hardware & engineering", "Software, data & ML", "Research & science", "Clinical, regulatory & quality", "Operations & business"];
const LEVEL_ORDER = ["Intern", "PhD", "Postdoc", "Senior", "Lead", NOT_STATED];

function ordered(preferred: readonly string[], present: ReadonlySet<string>): string[] {
  const extra = [...present].filter((value) => !preferred.includes(value)).sort((a, b) => a.localeCompare(b));
  return [...preferred, ...extra];
}

function countBy(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function byCountThenName(counts: ReadonlyMap<string, number>): string[] {
  return [...counts.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b));
}

export interface FacetOptions {
  readonly base: readonly string[];
  readonly all: readonly string[];
}

export function facetOptions(index: readonly IndexedRole[], facet: FacetId): FacetOptions {
  switch (facet) {
    case "mod": {
      const all = ordered(MODALITY_ORDER, new Set(index.map((item) => item.role.modality)));
      return { base: all, all };
    }
    case "fn": {
      const all = ordered(FUNCTION_ORDER, new Set(index.map((item) => item.role.fn)));
      return { base: all, all };
    }
    case "lvl": {
      const all = ordered(LEVEL_ORDER, new Set(index.map((item) => item.role.level)));
      return { base: all, all };
    }
    case "posted": {
      const all = Object.keys(POSTED_WINDOWS);
      return { base: all, all };
    }
    case "emp": {
      const all = byCountThenName(countBy(index.map((item) => item.role.employer)));
      return { base: all.slice(0, 5), all };
    }
    case "place": {
      const keys = index.flatMap((item) => item.placeKeys);
      const countries = [...new Set(keys.filter((key) => key.startsWith("c:")))];
      const places = [...new Set(keys.filter((key) => key.startsWith("p:")))].sort((a, b) => a.localeCompare(b));
      const countryCounts = countBy(index.flatMap((item) => item.role.places.map((place) => countryOf(place))).filter((country) => country !== ""));
      const topCountries = byCountThenName(countryCounts).slice(0, 3).map((country) => `c:${country}`);
      return { base: ["r:Remote", ...topCountries], all: ["r:Remote", ...countries.sort(), ...places] };
    }
  }
}

export function optionLabel(facet: FacetId, key: string): string {
  return facet === "place" ? key.slice(2) : key;
}

export function visibleOptions(options: FacetOptions, facet: FacetId, typeAhead: string, showAll: boolean): string[] {
  const query = typeAhead.toLowerCase();
  if (query !== "") {
    return options.all.filter((key) => optionLabel(facet, key).toLowerCase().includes(query)).slice(0, 8);
  }
  return [...(showAll ? options.all : options.base)];
}
