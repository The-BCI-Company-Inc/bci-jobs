import { escapeHtml } from "../src/core/markup.ts";
import { visitTotals, type VisitTotals } from "./analytics.ts";
import { applyTotals, type ApplyTotals } from "./outbound.ts";
import { shadowSummary, type ShadowSummary } from "./shadow.ts";
import { type Database } from "./database.ts";
import { renderPage, type AssetFetcher } from "./page.ts";
import { assess, type Assessment } from "./watchdog.ts";

export const STATUS_PATH = "/status";

function ago(at: string | null, now: string): string {
  if (at === null) {
    return "never";
  }
  const minutes = Math.max(0, Math.round((Date.parse(now) - Date.parse(at)) / 60000));
  return minutes < 90 ? `${minutes} minutes ago` : `${Math.round(minutes / 60)} hours ago`;
}

function row(label: string, value: string): string {
  return `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
}

export const VISIT_DAYS = 7;

function pairs(entries: readonly (readonly [string, number])[]): string {
  return entries.length === 0 ? "none yet" : entries.map(([label, n]) => `${label} ${n}`).join(", ");
}

export function visitsBody(totals: VisitTotals, applies: ApplyTotals): string {
  const table = [
    row(`Visits, last ${totals.days} days`, String(totals.total)),
    row("By kind of address", pairs(totals.byKind)),
    row("By kind of visitor", pairs(totals.byClient)),
    row("By country", pairs(totals.byCountry)),
    row(`Apply clicks, last ${applies.days} days`, String(applies.total)),
    row("Most applied to", pairs(applies.top)),
  ].join("");
  return `<h2>Visits</h2><p>Counted by this site itself: the day, the kind of address, the country and the kind of visitor. No address of a visitor and no browser string is kept. Pages and files the site serves from its own store (scripts, styles, images) are not counted here, and a page's visitors are also counted by Cloudflare Web Analytics, without cookies.</p><table>${table}</table>`;
}

export function shadowBody(shadow: ShadowSummary): string {
  const table = [
    row("Academic channels read", shadow.day === null ? "not yet" : `${shadow.read} on ${shadow.day}`),
    row("Channels that stopped us", String(shadow.stopped)),
    row("Items seen so far", String(shadow.items)),
  ].join("");
  return `<h2>Academic channels</h2><p>Read once a day to measure what each channel carries; nothing read there is listed.</p><table>${table}</table>`;
}

export function statusBody(assessment: Assessment, totals: VisitTotals, applies: ApplyTotals, shadow: ShadowSummary): string {
  const { pulse, problems } = assessment;
  const summary = problems.length === 0 ? "<p>Everything is running as it should.</p>" : `<ul>${problems.map((problem) => `<li>${escapeHtml(problem.message)}</li>`).join("")}</ul>`;
  const table = [
    row("Last collector run", ago(pulse.lastFinishedAt, pulse.at)),
    row("Open roles", String(pulse.openRoles)),
    row("List published", ago(pulse.snapshotMovedAt, pulse.at)),
    row("List on the site", pulse.snapshotKey === null ? "nothing published yet" : pulse.liveAt === null ? "not yet" : ago(pulse.liveAt, pulse.at)),
    row("Builds in the last day", String(pulse.buildsToday)),
    row("Closings held in the last day", String(pulse.held.length)),
  ].join("");
  return `${summary}<table>${table}</table>${visitsBody(totals, applies)}${shadowBody(shadow)}`;
}

export async function statusResponse(db: Database, assets: AssetFetcher, now: string): Promise<Response> {
  const assessment = await assess(db, now);
  return renderPage(assets, 200, "Status", statusBody(assessment, await visitTotals(db, now.slice(0, 10), VISIT_DAYS), await applyTotals(db, now.slice(0, 10), VISIT_DAYS), await shadowSummary(db)));
}
