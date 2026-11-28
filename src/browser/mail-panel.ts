import { subscribe, subscribeMode } from "../adapters/subscribe.ts";
import { isEmailAddress, mailPanelHtml, type MailModel, type MailScope } from "../core/mail.ts";
import { closestOf, find, isPhone } from "./dom.ts";

export interface SearchScope {
  readonly hasSearch: boolean;
  readonly summary: string;
  readonly total: number;
  readonly query: string;
}

export const NO_SEARCH: SearchScope = { hasSearch: false, summary: "", total: 0, query: "" };

const panel = find(HTMLElement, "#panel");
const scrim = find(HTMLElement, "#mscrim");
const devDoor = find(HTMLElement, "#dev");

let trigger: HTMLElement | null = null;
let isOpen = false;
let openedAtScroll = 0;
let scope: SearchScope = NO_SEARCH;
let model: MailModel = { phase: "empty", scope: "all", email: "", hasSearch: false, searchSummary: "", searchTotal: 0 };

function draw(): void {
  panel.innerHTML = mailPanelHtml(model);
}

function place(): void {
  if (isPhone() || trigger === null) {
    panel.style.left = "";
    panel.style.top = "";
    return;
  }
  const box = trigger.getBoundingClientRect();
  const width = Math.min(340, innerWidth - 32);
  const left = Math.max(16, Math.min(box.right - width, innerWidth - width - 16));
  panel.style.width = `${width}px`;
  panel.style.left = `${left}px`;
  panel.style.top = `${box.bottom + 6}px`;
  panel.style.transformOrigin = `${box.right - left}px top`;
}

function withScope(next: SearchScope): void {
  scope = next;
  model = { ...model, hasSearch: next.hasSearch, searchSummary: next.summary, searchTotal: next.total };
}

export function closeMail(restoreFocus = true): void {
  if (!isOpen) {
    return;
  }
  isOpen = false;
  panel.removeAttribute("data-open");
  scrim.removeAttribute("data-open");
  devDoor.hidden = true;
  if (trigger !== null) {
    trigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      trigger.focus({ preventScroll: true });
    }
  }
}

export function openMail(from: HTMLElement, next: SearchScope): void {
  trigger = from;
  withScope(next);
  const scoped: MailScope = next.hasSearch ? "search" : "all";
  model = { ...model, phase: "empty", email: "", scope: scoped };
  draw();
  place();
  isOpen = true;
  openedAtScroll = scrollY;
  panel.setAttribute("data-open", "");
  scrim.setAttribute("data-open", "");
  from.setAttribute("aria-expanded", "true");
  setTimeout(() => {
    const input = panel.querySelector("#mailEmail");
    if (input instanceof HTMLInputElement) {
      input.focus({ preventScroll: true });
    }
  }, 0);
}

export function toggleMail(from: HTMLElement, next: SearchScope): void {
  if (isOpen && trigger === from) {
    closeMail();
  } else {
    openMail(from, next);
  }
}

export function refreshMailScope(next: SearchScope): void {
  if (!isOpen || trigger?.id !== "mailBtn") {
    return;
  }
  if (!next.hasSearch) {
    closeMail(false);
    return;
  }
  withScope(next);
  if (model.phase !== "sent") {
    draw();
  }
}

export function mailIsOpen(): boolean {
  return isOpen;
}

document.addEventListener("click", (event) => {
  if (isOpen && !closestOf(HTMLElement, event.target, "#panel, #subBtn, #mailBtn, #dev")) {
    closeMail(false);
  }
});
addEventListener(
  "scroll",
  () => {
    if (isOpen && !isPhone() && model.phase !== "sent" && Math.abs(scrollY - openedAtScroll) > 8) {
      closeMail(false);
    }
  },
  { passive: true },
);
addEventListener("resize", () => {
  if (isOpen) {
    place();
  }
});
scrim.addEventListener("click", () => {
  closeMail();
});
panel.addEventListener("click", (event) => {
  if (closestOf(HTMLElement, event.target, "[data-mclose]")) {
    closeMail();
    return;
  }
  if (closestOf(HTMLElement, event.target, "#mailAgain")) {
    model = { ...model, phase: "empty", email: "" };
    devDoor.hidden = true;
    draw();
    const input = panel.querySelector("#mailEmail");
    if (input instanceof HTMLInputElement) {
      input.focus();
    }
  }
});
panel.addEventListener("change", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.name === "scope") {
    model = { ...model, scope: target.value === "search" ? "search" : "all" };
  }
});
panel.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = find(HTMLInputElement, "#mailEmail", panel);
  const email = input.value.trim();
  if (!isEmailAddress(email)) {
    model = { ...model, phase: "error", email };
    draw();
    find(HTMLInputElement, "#mailEmail", panel).focus();
    return;
  }
  void subscribe({ email, scope: model.scope, searchQuery: scope.query }).then((result) => {
    model = { ...model, phase: result.accepted ? "sent" : "error", email };
    draw();
    devDoor.hidden = subscribeMode !== "local" || !result.accepted;
    const again = panel.querySelector("#mailAgain");
    if (again instanceof HTMLElement) {
      again.focus({ preventScroll: true });
    }
  });
});
panel.addEventListener("keydown", (event) => {
  if (event.key !== "Tab") {
    return;
  }
  const focusable = [...panel.querySelectorAll("input,button")].filter((item): item is HTMLInputElement | HTMLButtonElement => (item instanceof HTMLInputElement || item instanceof HTMLButtonElement) && !item.disabled);
  const first = focusable[0];
  const last = focusable.at(-1);
  if (first === undefined || last === undefined) {
    return;
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isOpen) {
    event.preventDefault();
    closeMail();
  }
});
find(HTMLElement, "#devLink").addEventListener("click", () => {
  closeMail(false);
  location.assign("/joined/");
});
