import { escapeHtml } from "../src/core/markup.ts";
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

export function statusBody(assessment: Assessment): string {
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
  return `${summary}<table>${table}</table>`;
}

export async function statusResponse(db: Database, assets: AssetFetcher, now: string): Promise<Response> {
  const assessment = await assess(db, now);
  return renderPage(assets, 200, "Status", statusBody(assessment));
}
