import { queryFromState, stateFromQuery } from "../core/query.ts";
import {
  FACET_IDS,
  clampPage,
  countOption,
  facetOptions,
  filterRoles,
  indexRoles,
  isFiltering,
  pageSlice,
  searchTerms,
  selectionOf,
  toggleChoice,
  type Choice,
  type FacetId,
  type FilterState,
  type IndexedRole,
  type SortOrder,
} from "../core/filter.ts";
import { todayUtc } from "../core/dates.ts";
import {
  FACET_DEFINITIONS,
  chipHtml,
  countText,
  listHtml,
  moreLabel,
  optionsHtml,
  pagerHtml,
  searchSummary,
  type RailView,
} from "../core/markup.ts";
import { closestOf, EASE, find, findAll, reducedMotion } from "./dom.ts";
import { loadRoles } from "./load-roles.ts";
import { closeMail, mailIsOpen, refreshMailScope, toggleMail } from "./mail-panel.ts";

function isFacet(value: string | undefined): value is FacetId {
  return FACET_IDS.some((facet) => facet === value);
}

async function start(): Promise<void> {
  const roles = await loadRoles();
  const index = indexRoles(roles, todayUtc(Date.now()));
  const fromAddress = stateFromQuery(location.search);

  let state: FilterState = { ...fromAddress, page: 1 };
  let active: string | null = null;
  const typeAhead: Record<string, string> = { place: "", emp: "" };
  const showAll: Record<string, boolean> = { place: false, emp: false };

  const search = find(HTMLInputElement, "#q");
  const field = find(HTMLElement, "#field");
  const list = find(HTMLElement, "#list");
  const pager = find(HTMLElement, "#pager");
  const count = find(HTMLElement, "#count");
  const chips = find(HTMLElement, "#chips");
  const barChips = find(HTMLElement, "#barChips");
  const secs = find(HTMLElement, "#secs");
  const cols = find(HTMLElement, "#cols");
  const filtersButton = find(HTMLButtonElement, "#filtersBtn");
  const filtersBadge = find(HTMLElement, "#fBadge");
  const clearButtons = findAll(HTMLButtonElement, "#clearAll, #clearAll2");
  const sortButton = find(HTMLButtonElement, "#sortBtn");
  const sortPopover = find(HTMLElement, "#sortpop");
  const mailButton = find(HTMLButtonElement, "#mailBtn");

  const railView = (): RailView => ({ index, selection: selectionOf(state.choices), terms: searchTerms(state.query), typeAhead, showAll });
  const result = (): IndexedRole[] => filterRoles(index, state);

  function writeAddress(): void {
    history.replaceState({ active }, "", `${location.pathname}${queryFromState(state)}`);
  }

  function updateRail(): void {
    const view = railView();
    for (const section of findAll(HTMLElement, ".sec", secs)) {
      const facet = section.dataset["id"];
      if (!isFacet(facet)) {
        continue;
      }
      const chosen = view.selection[facet];
      const badge = find(HTMLElement, ".badge", section);
      badge.hidden = chosen.size === 0;
      badge.textContent = String(chosen.size);
      for (const option of findAll(HTMLElement, ".opt", section)) {
        const key = option.dataset["k"] ?? "";
        const total = countOption(index, view.selection, view.terms, facet, key);
        const on = chosen.has(key);
        find(HTMLInputElement, ".cb", option).checked = on;
        find(HTMLElement, ".cnt", option).textContent = String(total);
        option.toggleAttribute("data-zero", total === 0 && !on);
      }
    }
    for (const button of clearButtons) {
      button.toggleAttribute("data-on", state.choices.length > 0);
    }
  }

  function renderOptions(facet: FacetId): void {
    const definition = FACET_DEFINITIONS.find((candidate) => candidate.id === facet);
    const target = secs.querySelector(`[data-opts="${facet}"]`);
    if (definition === undefined || target === null) {
      return;
    }
    target.innerHTML = optionsHtml(railView(), definition, facetOptions(index, facet));
    const more = secs.querySelector(`[data-more="${facet}"]`);
    if (more instanceof HTMLElement) {
      more.hidden = (typeAhead[facet] ?? "") !== "";
      more.textContent = moreLabel(definition, showAll[facet] === true);
    }
    updateRail();
  }

  function renderList(): void {
    const rows = result();
    state = { ...state, page: clampPage(state.page, rows.length) };
    count.textContent = countText(rows.length);
    list.innerHTML = listHtml(pageSlice(rows, state.page), active, queryFromState(state));
    pager.innerHTML = pagerHtml(rows.length, state.page);
    barChips.toggleAttribute("data-on", isFiltering(state));
    filtersBadge.hidden = state.choices.length === 0;
    filtersBadge.textContent = String(state.choices.length);
    writeAddress();
  }

  function renderChips(animate: boolean): void {
    const existing = new Map(findAll(HTMLElement, ".chip:not([data-leaving])", chips).map((chip) => [chip.dataset["key"] ?? "", chip]));
    const wanted = state.choices.map((choice) => `${choice.facet}|${choice.key}`);
    for (const [key, chip] of existing) {
      if (!wanted.includes(key)) {
        chip.setAttribute("data-leaving", "");
        if (chip instanceof HTMLButtonElement) {
          chip.disabled = true;
        }
        const frames = reducedMotion() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.95)" }];
        chip.animate(frames, { duration: 130, easing: EASE }).onfinish = () => {
          chip.remove();
        };
      }
    }
    for (const choice of state.choices) {
      if (existing.has(`${choice.facet}|${choice.key}`)) {
        continue;
      }
      chips.insertAdjacentHTML("beforeend", chipHtml(choice));
      const added = chips.lastElementChild;
      if (animate && added !== null) {
        const frames = reducedMotion() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "scale(.95)" }, { opacity: 1, transform: "scale(1)" }];
        added.animate(frames, { duration: 130, easing: EASE });
      }
    }
  }

  function mailScope(): { hasSearch: boolean; summary: string; total: number; query: string } {
    return { hasSearch: isFiltering(state), summary: searchSummary(state), total: result().length, query: queryFromState({ ...state, page: 1 }) };
  }

  function refresh(): void {
    state = { ...state, page: 1 };
    renderList();
    updateRail();
    renderChips(true);
    refreshMailScope(mailScope());
  }

  function choose(facet: FacetId, key: string, on: boolean): void {
    const choice: Choice = { facet, key };
    state = { ...state, choices: toggleChoice(state.choices, choice, on) };
    refresh();
  }

  function clearAll(): void {
    state = { ...state, choices: [] };
    refresh();
  }

  function clearSearch(): void {
    search.value = "";
    state = { ...state, query: "" };
    field.toggleAttribute("data-has", false);
    refresh();
  }

  function goToPage(page: number): void {
    const total = result().length;
    if (page < 1 || page === state.page || page > clampPage(page, total)) {
      return;
    }
    state = { ...state, page };
    renderList();
    const top = find(HTMLElement, "#bar").getBoundingClientRect().top + scrollY - 72;
    scrollTo(0, Math.max(0, top));
  }

  function setSectionOpen(section: Element, opening: boolean): void {
    section.toggleAttribute("data-open", opening);
    const header = section.querySelector(".sec-h");
    header?.setAttribute("aria-expanded", String(opening));
    const mark = section.querySelector(".pm");
    if (mark !== null) {
      mark.textContent = opening ? "−" : "+";
    }
  }

  function closeSort(): void {
    if (sortPopover.hasAttribute("data-open")) {
      sortPopover.removeAttribute("data-open");
      sortButton.setAttribute("aria-expanded", "false");
    }
  }

  function setSort(sort: SortOrder): void {
    state = { ...state, sort, page: 1 };
    for (const item of findAll(HTMLElement, "button", sortPopover)) {
      item.setAttribute("aria-checked", String(item.dataset["sort"] === sort));
    }
    sortButton.textContent = `${sort === "new" ? "Newest" : "Oldest"} ▾`;
    closeSort();
    renderList();
  }

  function moveActive(step: number): void {
    const rows = result();
    if (rows.length === 0) {
      return;
    }
    const position = rows.findIndex((row) => row.role.id === active);
    const first = (state.page - 1) * 25;
    const target = position < 0 ? (step > 0 ? first : Math.min(rows.length, state.page * 25) - 1) : Math.min(rows.length - 1, Math.max(0, position + step));
    const next = rows[target];
    if (next === undefined) {
      return;
    }
    active = next.role.id;
    const page = Math.floor(target / 25) + 1;
    if (page !== state.page) {
      state = { ...state, page };
      renderList();
    }
    for (const row of findAll(HTMLElement, ".row[aria-current]", list)) {
      row.removeAttribute("aria-current");
    }
    const row = list.querySelector(`.row[data-id="${active}"]`);
    if (row instanceof HTMLElement) {
      row.setAttribute("aria-current", "true");
      row.scrollIntoView({ block: "nearest" });
    }
    writeAddress();
  }

  search.addEventListener("input", () => {
    state = { ...state, query: search.value };
    field.toggleAttribute("data-has", search.value.length > 0);
    refresh();
  });
  find(HTMLElement, "#qx").addEventListener("click", () => {
    clearSearch();
    search.focus();
  });

  secs.addEventListener("click", (event) => {
    const header = closestOf(HTMLElement, event.target, ".sec-h");
    const section = header?.parentElement;
    if (header !== null && section !== null && section !== undefined) {
      setSectionOpen(section, !section.hasAttribute("data-open"));
      return;
    }
    const more = closestOf(HTMLElement, event.target, "[data-more]");
    const facet = more?.dataset["more"];
    if (more !== null && isFacet(facet)) {
      showAll[facet] = showAll[facet] !== true;
      renderOptions(facet);
    }
  });
  secs.addEventListener("change", (event) => {
    const option = closestOf(HTMLElement, event.target, ".opt");
    const facet = option?.dataset["f"];
    if (option !== null && isFacet(facet) && event.target instanceof HTMLInputElement) {
      choose(facet, option.dataset["k"] ?? "", event.target.checked);
    }
  });
  secs.addEventListener("input", (event) => {
    const target = event.target;
    const facet = target instanceof HTMLInputElement ? target.dataset["ta"] : undefined;
    if (target instanceof HTMLInputElement && isFacet(facet)) {
      typeAhead[facet] = target.value;
      renderOptions(facet);
    }
  });
  chips.addEventListener("click", (event) => {
    const chip = closestOf(HTMLElement, event.target, ".chip");
    if (chip === null || chip.hasAttribute("data-leaving")) {
      return;
    }
    const [facet, ...rest] = (chip.dataset["key"] ?? "").split("|");
    if (isFacet(facet)) {
      choose(facet, rest.join("|"), false);
    }
  });
  for (const button of clearButtons) {
    button.addEventListener("click", clearAll);
  }
  filtersButton.addEventListener("click", () => {
    const opening = !cols.hasAttribute("data-filters-open");
    cols.toggleAttribute("data-filters-open", opening);
    filtersButton.setAttribute("aria-expanded", String(opening));
  });
  find(HTMLElement, "#hideFilters").addEventListener("click", () => {
    cols.removeAttribute("data-filters-open");
    filtersButton.setAttribute("aria-expanded", "false");
  });
  sortButton.addEventListener("click", (event) => {
    event.stopPropagation();
    const opening = !sortPopover.hasAttribute("data-open");
    closeMail(false);
    sortPopover.toggleAttribute("data-open", opening);
    sortButton.setAttribute("aria-expanded", String(opening));
  });
  sortPopover.addEventListener("click", (event) => {
    const item = closestOf(HTMLElement, event.target, "[data-sort]");
    if (item !== null) {
      setSort(item.dataset["sort"] === "old" ? "old" : "new");
    }
  });
  document.addEventListener("click", (event) => {
    if (!closestOf(HTMLElement, event.target, "#sortpop, #sortBtn")) {
      closeSort();
    }
  });
  mailButton.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleMail(mailButton, mailScope());
  });
  list.addEventListener("click", (event) => {
    if (closestOf(HTMLElement, event.target, "#emptyClear")) {
      clearSearch();
      clearAll();
      return;
    }
    const row = closestOf(HTMLElement, event.target, "a.row");
    if (row !== null) {
      active = row.dataset["id"] ?? null;
      writeAddress();
    }
  });
  pager.addEventListener("click", (event) => {
    const button = closestOf(HTMLButtonElement, event.target, "[data-page]");
    if (button !== null && !button.disabled) {
      goToPage(Number(button.dataset["page"]));
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (event.key === "Escape") {
      if (sortPopover.hasAttribute("data-open")) {
        closeSort();
      } else if (typing && event.target === search && search.value !== "") {
        clearSearch();
      } else if (typing && event.target instanceof HTMLElement) {
        event.target.blur();
      }
      return;
    }
    if (mailIsOpen() || typing) {
      return;
    }
    if (event.key === "/") {
      event.preventDefault();
      search.focus();
    } else if (event.key === "j") {
      moveActive(1);
    } else if (event.key === "k") {
      moveActive(-1);
    } else if (event.key === "Enter" && active !== null && !closestOf(HTMLElement, event.target, "a, button")) {
      const row = list.querySelector(`.row[data-id="${active}"]`);
      if (row instanceof HTMLAnchorElement) {
        event.preventDefault();
        location.assign(row.href);
      }
    }
  });

  const remembered: unknown = history.state;
  if (typeof remembered === "object" && remembered !== null && "active" in remembered && typeof remembered.active === "string") {
    active = remembered.active;
  }
  search.value = state.query;
  field.toggleAttribute("data-has", state.query.length > 0);
  state = { ...state, page: fromAddress.page };
  if (location.search !== "" || active !== null) {
    renderList();
  }
  updateRail();
  renderChips(false);
  barChips.toggleAttribute("data-on", isFiltering(state));
  for (const facet of FACET_IDS) {
    if (state.choices.some((choice) => choice.facet === facet)) {
      const section = secs.querySelector(`.sec[data-id="${facet}"]`);
      if (section !== null) {
        setSectionOpen(section, true);
      }
    }
  }
}

void start();
