import { filterRoles, indexRoles } from "../core/filter.ts";
import { todayUtc } from "../core/dates.ts";
import { roleAddress } from "../core/address.ts";
import { queryFromState, stateFromQuery } from "../core/query.ts";
import { closestOf, find } from "./dom.ts";
import { loadRoles } from "./load-roles.ts";

const back = find(HTMLAnchorElement, "#backLink");
const here = find(HTMLElement, "[data-role-id]").dataset["roleId"] ?? "";
const search = location.search;

function cameFromList(): boolean {
  return document.referrer !== "" && new URL(document.referrer).origin === location.origin && new URL(document.referrer).pathname === "/";
}

back.addEventListener("click", (event) => {
  if (cameFromList() && history.length > 1) {
    event.preventDefault();
    history.back();
  }
});

function goBack(): void {
  if (cameFromList() && history.length > 1) {
    history.back();
  } else {
    location.assign(back.href);
  }
}

async function start(): Promise<void> {
  const state = stateFromQuery(search);
  back.href = `/${queryFromState(state)}`;
  const index = indexRoles(await loadRoles(), todayUtc(Date.now()));
  const rows = filterRoles(index, state);
  const position = rows.findIndex((row) => row.role.id === here);
  if (position < 0) {
    return;
  }
  const previous = rows[position - 1];
  const next = rows[position + 1];
  const pageOf = (target: number): string => queryFromState({ ...state, page: Math.floor(target / 25) + 1 });
  const hrefFor = (target: number, row: typeof previous): string => (row === undefined ? "" : `${roleAddress(row.role.slug)}${pageOf(target)}`);
  const stepper = find(HTMLElement, "#pos");
  find(HTMLElement, "#posText", stepper).textContent = `${position + 1} of ${rows.length}`;
  const previousLink = find(HTMLAnchorElement, "#prevBtn", stepper);
  const nextLink = find(HTMLAnchorElement, "#nextBtn", stepper);
  for (const [link, row, target] of [
    [previousLink, previous, position - 1],
    [nextLink, next, position + 1],
  ] as const) {
    if (row === undefined) {
      link.setAttribute("aria-disabled", "true");
      link.removeAttribute("href");
    } else {
      link.href = hrefFor(target, row);
      link.removeAttribute("aria-disabled");
    }
  }
  stepper.hidden = false;
  document.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey || closestOf(HTMLElement, event.target, "input, textarea")) {
      return;
    }
    if (event.key === "j" && next !== undefined) {
      location.assign(nextLink.href);
    } else if (event.key === "k" && previous !== undefined) {
      location.assign(previousLink.href);
    }
  });
}

document.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || closestOf(HTMLElement, event.target, "input, textarea")) {
    return;
  }
  if (event.key === "Escape") {
    goBack();
  } else if (event.key === "a") {
    document.querySelector<HTMLAnchorElement>("[data-apply]")?.click();
  }
});

void start();
