import { formatShortDate } from "./dates.ts";
import { roleAddress } from "./address.ts";
import {
  PAGE_SIZE,
  countOption,
  facetOptions,
  optionLabel,
  pageCount,
  visibleOptions,
  type Choice,
  type FacetId,
  type FacetOptions,
  type FilterState,
  type IndexedRole,
  type Selection,
} from "./filter.ts";
import { placeText } from "./places.ts";
import { NOT_STATED, type ListedRole } from "./role.ts";

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

export interface FacetDefinition {
  readonly id: FacetId;
  readonly label: string;
  readonly typeAhead: string | null;
  readonly openAtStart: boolean;
}

export const FACET_DEFINITIONS: readonly FacetDefinition[] = [
  { id: "mod", label: "Modality", typeAhead: null, openAtStart: true },
  { id: "fn", label: "Function", typeAhead: null, openAtStart: false },
  { id: "lvl", label: "Level", typeAhead: null, openAtStart: false },
  { id: "place", label: "Place", typeAhead: "Enter a place", openAtStart: false },
  { id: "emp", label: "Employer", typeAhead: "Enter an employer", openAtStart: false },
  { id: "posted", label: "Posted", typeAhead: null, openAtStart: false },
];

export function rowHtml(role: ListedRole, current: boolean, search: string): string {
  const place = placeText(role);
  const eyebrow = role.lab === null ? role.employer : `${role.employer} · ${role.lab}`;
  return `<a class="row" href="${escapeHtml(roleAddress(role.slug) + search)}" data-id="${escapeHtml(role.id)}"${current ? ' aria-current="true"' : ""}><span class="eb">${escapeHtml(eyebrow)}</span><span class="dt">${formatShortDate(role.listedOn)}</span><span class="ti">${escapeHtml(role.title)}</span><span class="pl${place === NOT_STATED ? " ns" : ""}">${escapeHtml(place)}</span></a>`;
}

export function countText(total: number): string {
  return `${total} ${total === 1 ? "role" : "roles"}`;
}

export function listHtml(rows: readonly IndexedRole[], currentId: string | null, search: string): string {
  if (rows.length === 0) {
    return `<div class="empty">No roles match these filters.<br><button class="btn btn-outline" type="button" id="emptyClear">Clear filters</button></div>`;
  }
  return rows.map((row) => rowHtml(row.role, row.role.id === currentId, search)).join("");
}

export function pagerHtml(total: number, page: number): string {
  if (total <= PAGE_SIZE) {
    return "";
  }
  const pages = pageCount(total);
  const from = (page - 1) * PAGE_SIZE;
  const shown = Math.min(PAGE_SIZE, total - from);
  const caption = `${from + 1}–${from + shown} of ${total}`;
  const numbers = Array.from({ length: pages }, (_, position) => position + 1)
    .map((number) => `<button class="pgb" type="button" data-page="${number}"${number === page ? ' aria-current="page"' : ""} aria-label="Page ${number}">${number}</button>`)
    .join("");
  return `<div class="pager-d"><span class="cap">${caption}</span><div class="pg"><button class="pgb" type="button" data-page="${page - 1}" aria-label="Previous page"${page === 1 ? " disabled" : ""}>‹</button>${numbers}<button class="pgb" type="button" data-page="${page + 1}" aria-label="Next page"${page === pages ? " disabled" : ""}>›</button></div></div><div class="pager-m"><div class="cap">${caption} · Page ${page} of ${pages}</div><div class="two"><button type="button" data-page="${page - 1}"${page === 1 ? " disabled" : ""}>Previous</button><button type="button" data-page="${page + 1}"${page === pages ? " disabled" : ""}>Next</button></div></div>`;
}

export function optionHtml(facet: FacetId, key: string, count: number, checked: boolean): string {
  const zero = count === 0 && !checked;
  return `<label class="opt" data-f="${facet}" data-k="${escapeHtml(key)}"${zero ? " data-zero" : ""}><input class="cb" type="checkbox"${checked ? " checked" : ""}><span class="lbl">${escapeHtml(optionLabel(facet, key))}</span><span class="cnt">${count}</span></label>`;
}

export interface RailView {
  readonly index: readonly IndexedRole[];
  readonly selection: Selection;
  readonly terms: readonly string[];
  readonly typeAhead: Readonly<Record<string, string>>;
  readonly showAll: Readonly<Record<string, boolean>>;
}

export function optionsHtml(view: RailView, facet: FacetDefinition, options: FacetOptions): string {
  const keys = visibleOptions(options, facet.id, view.typeAhead[facet.id] ?? "", view.showAll[facet.id] === true);
  return keys
    .map((key) => optionHtml(facet.id, key, countOption(view.index, view.selection, view.terms, facet.id, key), view.selection[facet.id].has(key)))
    .join("");
}

export function moreLabel(facet: FacetDefinition, showAll: boolean): string {
  return showAll ? "Fewer" : facet.id === "place" ? "All places" : "All employers";
}

export function sectionHtml(view: RailView, facet: FacetDefinition, open: boolean): string {
  const chosen = view.selection[facet.id].size;
  const options = facetOptions(view.index, facet.id);
  const typeAhead = facet.typeAhead;
  const input =
    typeAhead === null
      ? ""
      : `<input class="ta" type="text" data-ta="${facet.id}" placeholder="${typeAhead}" aria-label="${typeAhead}" autocomplete="off" spellcheck="false" value="${escapeHtml(view.typeAhead[facet.id] ?? "")}">`;
  const more = typeAhead === null ? "" : `<button class="more" type="button" data-more="${facet.id}"${(view.typeAhead[facet.id] ?? "") === "" ? "" : " hidden"}>${moreLabel(facet, view.showAll[facet.id] === true)}</button>`;
  return `<section class="sec" data-id="${facet.id}"${open ? " data-open" : ""}><button class="sec-h" type="button" aria-expanded="${open}"><span>${facet.label}</span><span class="sec-r"><span class="badge"${chosen === 0 ? " hidden" : ""}>${chosen}</span><span class="pm" aria-hidden="true">${open ? "−" : "+"}</span></span></button><div class="sec-b"><div class="sec-in"><div class="sec-pad">${input}<div class="${typeAhead === null ? "" : "scroll"}" data-opts="${facet.id}">${optionsHtml(view, facet, options)}</div>${more}</div></div></div></section>`;
}

export function railHtml(view: RailView, open: ReadonlySet<FacetId>): string {
  return FACET_DEFINITIONS.map((facet) => sectionHtml(view, facet, open.has(facet.id))).join("");
}

export function chipHtml(choice: Choice): string {
  const label = escapeHtml(optionLabel(choice.facet, choice.key));
  return `<button type="button" class="chip" data-key="${escapeHtml(`${choice.facet}|${choice.key}`)}" aria-label="Remove ${label}"><span>${label}</span><span class="x" aria-hidden="true">×</span></button>`;
}

export function searchSummary(state: FilterState): string {
  const parts = state.choices.map((choice) => optionLabel(choice.facet, choice.key));
  if (state.query.trim() !== "") {
    parts.unshift(`“${state.query.trim()}”`);
  }
  return parts.join(" · ");
}
