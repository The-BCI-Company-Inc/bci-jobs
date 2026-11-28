import { queryFromState, stateFromQuery } from "../core/query.ts";
import { closestOf, find } from "./dom.ts";

const back = find(HTMLAnchorElement, "#backLink");
back.href = `/${queryFromState(stateFromQuery(location.search))}`;

function cameFromList(): boolean {
  if (document.referrer === "") {
    return false;
  }
  const referrer = new URL(document.referrer);
  return referrer.origin === location.origin && referrer.pathname === "/";
}

function goBack(): void {
  if (cameFromList() && history.length > 1) {
    history.back();
  } else {
    location.assign(back.href);
  }
}

back.addEventListener("click", (event) => {
  if (cameFromList() && history.length > 1) {
    event.preventDefault();
    history.back();
  }
});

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
