import { absoluteUrl } from "../src/core/address.ts";
import { instantField, textField } from "../src/core/door.ts";
import { integerField, rowFields, rowList, type Database } from "./database.ts";
import { recordEvent } from "./events.ts";
import { type EmailSender, SENDER } from "./outgoing.ts";
import { readPointer } from "./pointer.ts";

export const STALE_COLLECTOR_MILLISECONDS = 20 * 60 * 1000;
export const NOT_LIVE_MILLISECONDS = 60 * 60 * 1000;
export const FIRST_RUN_GRACE_MILLISECONDS = 30 * 60 * 1000;
export const HELD_WINDOW_MILLISECONDS = 24 * 60 * 60 * 1000;

export type ProblemKind = "stale-collector" | "held" | "not-live";

export interface Problem {
  readonly id: string;
  readonly kind: ProblemKind;
  readonly message: string;
}

export interface Pulse {
  readonly at: string;
  readonly firstEventAt: string | null;
  readonly lastFinishedAt: string | null;
  readonly openRoles: number;
  readonly snapshotKey: string | null;
  readonly snapshotMovedAt: string | null;
  readonly liveAt: string | null;
  readonly buildsToday: number;
  readonly held: readonly { readonly at: string; readonly kind: string }[];
}

export interface Assessment {
  readonly pulse: Pulse;
  readonly problems: readonly Problem[];
}

function minutesBetween(from: string, to: string): number {
  return Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000));
}

async function newestEventAt(db: Database, kind: string, key: string | null): Promise<string | null> {
  const row = await db
    .prepare("SELECT at FROM events WHERE kind = ? AND (? IS NULL OR json_extract(detail, '$.key') = ?) ORDER BY id DESC LIMIT 1")
    .bind(kind, key, key)
    .first();
  return row === null ? null : instantField(rowFields(row, kind), "at", kind);
}

async function firstEventAt(db: Database): Promise<string | null> {
  const row = await db.prepare("SELECT at FROM events ORDER BY id ASC LIMIT 1").first();
  return row === null ? null : instantField(rowFields(row, "events"), "at", "events");
}

async function countOf(db: Database, sql: string, ...values: readonly (string | number)[]): Promise<number> {
  return integerField(rowFields(await db.prepare(sql).bind(...values).first(), "count"), "count", "count");
}

export async function takePulse(db: Database, now: string): Promise<Pulse> {
  const pointer = await readPointer(db);
  const heldSince = new Date(Date.parse(now) - HELD_WINDOW_MILLISECONDS).toISOString();
  const heldRows = rowList(
    await db.prepare("SELECT id, at, kind FROM events WHERE kind IN ('gate.held', 'publish.held') AND at > ? ORDER BY id ASC").bind(heldSince).all(),
    "held events",
  );
  return {
    at: now,
    firstEventAt: await firstEventAt(db),
    lastFinishedAt: await newestEventAt(db, "collector.finished", null),
    openRoles: await countOf(db, "SELECT COUNT(*) AS count FROM roles WHERE closed_on IS NULL"),
    snapshotKey: pointer.snapshotKey,
    snapshotMovedAt: pointer.snapshotKey === null ? null : pointer.movedAt,
    liveAt: pointer.snapshotKey === null ? null : await newestEventAt(db, "snapshot.live", pointer.snapshotKey),
    buildsToday: await countOf(db, "SELECT COUNT(*) AS count FROM events WHERE kind = 'build.requested' AND at > ?", new Date(Date.parse(now) - 24 * 60 * 60 * 1000).toISOString()),
    held: heldRows.map((row, index) => ({ at: instantField(row, "at", `held events[${index}]`), kind: textField(row, "kind", `held events[${index}]`) })),
  };
}

export function problemsIn(pulse: Pulse): readonly Problem[] {
  const problems: Problem[] = [];
  const day = pulse.at.slice(0, 10);
  const settling = pulse.lastFinishedAt === null && (pulse.firstEventAt === null || Date.parse(pulse.at) - Date.parse(pulse.firstEventAt) <= FIRST_RUN_GRACE_MILLISECONDS);
  if (!settling && (pulse.lastFinishedAt === null || Date.parse(pulse.at) - Date.parse(pulse.lastFinishedAt) > STALE_COLLECTOR_MILLISECONDS)) {
    problems.push({
      id: `stale-collector:${day}`,
      kind: "stale-collector",
      message: pulse.lastFinishedAt === null ? "The collector has never finished a run." : `The collector has not finished a run in ${minutesBetween(pulse.lastFinishedAt, pulse.at)} minutes. Visitors still see the last published list.`,
    });
  }
  const newestHeld = pulse.held.at(-1);
  if (newestHeld !== undefined) {
    problems.push({
      id: `held:${newestHeld.at}`,
      kind: "held",
      message: newestHeld.kind === "gate.held" ? "A source closed more than a fifth of its open roles at once. The closings are held for 48 hours and the roles stay open." : "A fall of more than a fifth in open roles was refused. The last good list is still published.",
    });
  }
  if (pulse.snapshotKey !== null && pulse.snapshotMovedAt !== null && pulse.liveAt === null && Date.parse(pulse.at) - Date.parse(pulse.snapshotMovedAt) > NOT_LIVE_MILLISECONDS) {
    problems.push({
      id: `not-live:${pulse.snapshotKey}`,
      kind: "not-live",
      message: `The list published ${minutesBetween(pulse.snapshotMovedAt, pulse.at)} minutes ago has not reached the site. Check the last build in the Cloudflare dashboard.`,
    });
  }
  return problems;
}

export async function assess(db: Database, now: string): Promise<Assessment> {
  const pulse = await takePulse(db, now);
  return { pulse, problems: problemsIn(pulse) };
}

async function recorded(db: Database, kind: string, id: string): Promise<boolean> {
  return (await db.prepare("SELECT id FROM events WHERE kind = ? AND json_extract(detail, '$.id') = ? LIMIT 1").bind(kind, id).first()) !== null;
}

export interface WatchdogContext {
  readonly db: Database;
  readonly sender: EmailSender | null;
  readonly owner: string | null;
  readonly now: string;
}

export interface WatchdogRun {
  readonly problems: number;
  readonly sent: number;
}

export async function runWatchdog(ctx: WatchdogContext): Promise<WatchdogRun> {
  if ((await firstEventAt(ctx.db)) === null) {
    await recordEvent(ctx.db, { at: ctx.now, kind: "watchdog.started", roleId: null, detail: {} });
  }
  const { problems } = await assess(ctx.db, ctx.now);
  let sent = 0;
  for (const problem of problems) {
    if (await recorded(ctx.db, "watchdog.alerted", problem.id)) {
      continue;
    }
    if (ctx.sender === null || ctx.owner === null) {
      if (!(await recorded(ctx.db, "watchdog.not-configured", problem.id))) {
        await recordEvent(ctx.db, { at: ctx.now, kind: "watchdog.not-configured", roleId: null, detail: { id: problem.id } });
      }
      continue;
    }
    try {
      await ctx.sender.send({
        to: ctx.owner,
        from: SENDER,
        subject: `BCI.JOBS needs a look: ${problem.kind}`,
        text: `${problem.message}\n\nThe live status page is ${absoluteUrl("/status")}`,
        html: `<p>${problem.message}</p><p><a href="${absoluteUrl("/status")}">The live status page</a></p>`,
      });
      await recordEvent(ctx.db, { at: ctx.now, kind: "watchdog.alerted", roleId: null, detail: { id: problem.id, kind: problem.kind } });
      sent += 1;
    } catch (error) {
      await recordEvent(ctx.db, { at: ctx.now, kind: "watchdog.failed", roleId: null, detail: { id: problem.id, reason: error instanceof Error ? error.message.slice(0, 200) : "unknown" } });
    }
  }
  return { problems: problems.length, sent };
}

