import { countText, escapeHtml } from "./markup.ts";

export type MailPhase = "empty" | "error" | "sent";
export type MailScope = "search" | "all";

export interface MailModel {
  readonly phase: MailPhase;
  readonly scope: MailScope;
  readonly email: string;
  readonly hasSearch: boolean;
  readonly searchSummary: string;
  readonly searchTotal: number;
}

export function isEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function mailPanelHtml(model: MailModel): string {
  if (model.phase === "sent") {
    return `<div class="panel-h"><b id="panelTitle">Check your email</b><button class="x2" type="button" data-mclose aria-label="Close">×</button></div><p class="sentp">We sent a link to <b>${escapeHtml(model.email)}</b>. The weekly email starts when you press it.</p><button class="again" type="button" id="mailAgain">Use another address</button>`;
  }
  const lead = model.hasSearch
    ? `<div class="radios"><label class="rad"><input type="radio" name="scope" value="search"${model.scope === "search" ? " checked" : ""}><span>This search<small>${escapeHtml(model.searchSummary)} · ${countText(model.searchTotal)}</small></span></label><label class="rad"><input type="radio" name="scope" value="all"${model.scope === "all" ? " checked" : ""}><span>All new roles in the field<small>Everything on the list</small></span></label></div>`
    : `<p>New roles in the field, every Monday.</p>`;
  const bad = model.phase === "error";
  const invalid = bad ? ' aria-invalid="true" aria-describedby="mailErr"' : "";
  const error = bad ? '<div class="err" id="mailErr" role="alert">Enter an email address like name@example.com.</div>' : "";
  return `<form id="mailForm" novalidate><div class="panel-h"><b id="panelTitle">Weekly email</b><button class="x2" type="button" data-mclose aria-label="Close">×</button></div>${lead}<input class="in" id="mailEmail" name="email" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" value="${escapeHtml(model.email)}" aria-label="Email address"${invalid}>${error}<button class="btn btn-primary" type="submit">Subscribe</button></form>`;
}
