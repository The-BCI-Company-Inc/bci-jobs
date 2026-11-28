import { EMPTY_STATE, FACET_IDS, type Choice, type FacetId, type FilterState } from "./filter.ts";

function decode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}

function asFacet(value: string): FacetId | undefined {
  return FACET_IDS.find((facet) => facet === value);
}

export function stateFromQuery(search: string): FilterState {
  let state = EMPTY_STATE;
  const choices: Choice[] = [];
  for (const pair of search.replace(/^\?/, "").split("&")) {
    if (pair === "") {
      continue;
    }
    const split = pair.indexOf("=");
    const name = decode(split < 0 ? pair : pair.slice(0, split));
    const value = decode(split < 0 ? "" : pair.slice(split + 1));
    if (name === "q") {
      state = { ...state, query: value };
    } else if (name === "sort" && value === "old") {
      state = { ...state, sort: "old" };
    } else if (name === "page" && /^\d+$/.test(value)) {
      state = { ...state, page: Math.max(1, Number(value)) };
    } else if (name === "f") {
      const colon = value.indexOf(":");
      const facet = asFacet(colon < 0 ? "" : value.slice(0, colon));
      if (facet !== undefined && !choices.some((choice) => choice.facet === facet && choice.key === value.slice(colon + 1))) {
        choices.push({ facet, key: value.slice(colon + 1) });
      }
    }
  }
  return { ...state, choices };
}

export function queryFromState(state: FilterState): string {
  const pairs: string[] = [];
  if (state.query.trim() !== "") {
    pairs.push(`q=${encodeURIComponent(state.query)}`);
  }
  for (const choice of state.choices) {
    pairs.push(`f=${encodeURIComponent(`${choice.facet}:${choice.key}`)}`);
  }
  if (state.sort === "old") {
    pairs.push("sort=old");
  }
  if (state.page > 1) {
    pairs.push(`page=${state.page}`);
  }
  return pairs.length === 0 ? "" : `?${pairs.join("&")}`;
}
