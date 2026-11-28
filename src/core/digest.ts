import { absoluteUrl, roleAddress } from "./address.ts";
import { filterRoles, indexRoles } from "./filter.ts";
import { escapeHtml } from "./markup.ts";
import { placeText } from "./places.ts";
import { queryFromState, stateFromQuery } from "./query.ts";
import { SITE_NAME } from "./site.ts";
import { isOpen, listedRole, type Role } from "./role.ts";
import { type MailScope } from "./mail.ts";
import { formatShortDate } from "./dates.ts";
import { MAINTAINER_ADDRESS, MAINTAINER_NAME } from "./site.ts";

export const DIGEST_WINDOW_DAYS = 7;
export const MAX_DIGEST_ROLES = 40;
export const MAX_QUERY_CHARACTERS = 300;

export interface Digest {
  readonly shown: readonly Role[];
  readonly total: number;
}

export function canonicalQuery(query: string): string {
  return queryFromState({ ...stateFromQuery(query.slice(0, MAX_QUERY_CHARACTERS)), page: 1, sort: "new" });
}

export function digestRoles(roles: readonly Role[], scope: MailScope, query: string, today: string): Digest {
  const open = roles.filter(isOpen);
  const index = indexRoles(open.map(listedRole), today);
  const state = scope === "search" ? stateFromQuery(query) : { ...stateFromQuery(""), query: "" };
  const wanted = new Set(filterRoles(index, state).filter((indexed) => indexed.daysOld <= DIGEST_WINDOW_DAYS).map((indexed) => indexed.role.id));
  const matching = open.filter((role) => wanted.has(role.id)).sort((left, right) => right.listedOn.localeCompare(left.listedOn) || left.id.localeCompare(right.id));
  return { shown: matching.slice(0, MAX_DIGEST_ROLES), total: matching.length };
}

export function digestSubject(total: number, today: string): string {
  return `${total} new ${total === 1 ? "role" : "roles"} in brain computer interfaces, week of ${formatShortDate(today)}`;
}

function seeAllUrl(scope: MailScope, query: string): string {
  return absoluteUrl(`/${scope === "search" ? canonicalQuery(query) : ""}`);
}

export function digestText(digest: Digest, scope: MailScope, query: string, unsubscribeUrl: string, postalAddress: string): string {
  const lines = digest.shown.map((role) => `${role.title}\n${role.employer}, ${placeText(listedRole(role))}\n${absoluteUrl(roleAddress(role.slug))}`);
  const more = digest.total > digest.shown.length ? [`And ${digest.total - digest.shown.length} more: ${seeAllUrl(scope, query)}`] : [];
  return [`New roles this week on ${SITE_NAME}`, "", ...lines.flatMap((line) => [line, ""]), ...more, `All roles: ${seeAllUrl(scope, query)}`, "", `You get this email because you asked for it at ${SITE_NAME}. Unsubscribe: ${unsubscribeUrl}`, `Maintained by ${MAINTAINER_NAME}, ${MAINTAINER_ADDRESS}`, postalAddress].join("\n");
}

export function digestHtml(digest: Digest, scope: MailScope, query: string, unsubscribeUrl: string, postalAddress: string): string {
  const items = digest.shown
    .map(
      (role) =>
        `<li style="margin:0 0 14px"><a href="${escapeHtml(absoluteUrl(roleAddress(role.slug)))}" style="color:#111;font-weight:600;text-decoration:underline">${escapeHtml(role.title)}</a><br><span style="color:#555">${escapeHtml(role.employer)}, ${escapeHtml(placeText(listedRole(role)))}</span></li>`,
    )
    .join("");
  const more = digest.total > digest.shown.length ? `<p>And ${digest.total - digest.shown.length} more on the site.</p>` : "";
  return `<!doctype html><html lang="en"><body style="margin:0;padding:24px;font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111;background:#fff"><div style="max-width:560px;margin:0 auto"><h1 style="font-size:20px;margin:0 0 16px">New roles this week on ${escapeHtml(SITE_NAME)}</h1><ul style="list-style:none;margin:0;padding:0">${items}</ul>${more}<p><a href="${escapeHtml(seeAllUrl(scope, query))}" style="color:#111">See all roles</a></p><hr style="border:0;border-top:1px solid #ddd;margin:24px 0"><p style="font-size:13px;color:#555">You get this email because you asked for it at ${escapeHtml(SITE_NAME)}. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#555">Unsubscribe</a>. Maintained by <a href="${escapeHtml(MAINTAINER_ADDRESS)}" style="color:#555">${escapeHtml(MAINTAINER_NAME)}</a>.<br>${escapeHtml(postalAddress)}</p></div></body></html>`;
}

export function confirmationText(confirmUrl: string): string {
  return [`Confirm your weekly email from ${SITE_NAME}`, "", `Open this link and press Confirm: ${confirmUrl}`, "", "If you did not ask for this, ignore this email. Nothing is saved until you confirm, and the link stops working after 7 days."].join("\n");
}

export function confirmationHtml(confirmUrl: string): string {
  return `<!doctype html><html lang="en"><body style="margin:0;padding:24px;font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111;background:#fff"><div style="max-width:560px;margin:0 auto"><h1 style="font-size:20px;margin:0 0 16px">Confirm your weekly email</h1><p>You asked for new brain computer interface roles from ${escapeHtml(SITE_NAME)} every Monday.</p><p><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;text-decoration:none;border-radius:6px">Open the confirmation page</a></p><p style="font-size:13px;color:#555">If you did not ask for this, ignore this email. Nothing is saved until you confirm, and the link stops working after 7 days.</p></div></body></html>`;
}
