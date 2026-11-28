import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Database } from "../../worker/database.ts";
import { listEvents, recordEvent } from "../../worker/events.ts";
import { type OutgoingEmail } from "../../worker/outgoing.ts";
import { movePointer } from "../../worker/pointer.ts";
import { handleRequest } from "../../worker/serve.ts";
import { NOT_LIVE_MILLISECONDS, STALE_COLLECTOR_MILLISECONDS, assess, runWatchdog } from "../../worker/watchdog.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

let local: LocalDatabase;
let db: Database;

beforeAll(async () => {
  local = await openLocalDatabase("watchdog");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

beforeEach(async () => {
  await db.prepare("DELETE FROM events").run();
  await db.prepare("UPDATE pointer SET snapshot_key = NULL, previous_key = NULL WHERE name = 'published'").run();
});

const T0 = Date.parse("2026-11-28T06:00:00Z");
const at = (minutes: number): string => new Date(T0 + minutes * 60000).toISOString();

async function finished(minutes: number): Promise<void> {
  await recordEvent(db, { at: at(minutes), kind: "collector.finished", roleId: null, detail: { read: 1, failed: 0, published: false } });
}

function mailbox(): { sender: { send(message: OutgoingEmail): Promise<unknown> }; sent: OutgoingEmail[] } {
  const sent: OutgoingEmail[] = [];
  return { sent, sender: { send: (message) => Promise.resolve(sent.push(message)) } };
}

describe("what the watchdog notices", () => {
  test("a collector that finished lately is no problem", async () => {
    await finished(0);
    expect((await assess(db, at(10))).problems).toEqual([]);
  });

  test("a collector silent for longer than the limit is a problem, and a day apart is a new one", async () => {
    await finished(0);
    const limit = STALE_COLLECTOR_MILLISECONDS / 60000;
    expect((await assess(db, at(limit))).problems).toEqual([]);
    const late = await assess(db, at(limit + 1));
    expect(late.problems.map((problem) => problem.kind)).toEqual(["stale-collector"]);
    expect(late.problems[0]?.message).toContain("21 minutes");
    const nextDay = await assess(db, at(26 * 60));
    expect(nextDay.problems[0]?.id).not.toBe(late.problems[0]?.id);
  });

  test("a collector that has never finished is a problem, but not in the first half hour after the first sign of life", async () => {
    expect((await assess(db, at(0))).problems).toEqual([]);
    await recordEvent(db, { at: at(0), kind: "watchdog.started", roleId: null, detail: {} });
    expect((await assess(db, at(30))).problems).toEqual([]);
    expect((await assess(db, at(31))).problems.map((problem) => problem.kind)).toEqual(["stale-collector"]);
  });

  test("the first watchdog run with an empty record marks the start, and sends nothing", async () => {
    const box = mailbox();
    expect(await runWatchdog({ db, sender: box.sender, owner: "owner@example.com", now: at(0) })).toEqual({ problems: 0, sent: 0 });
    expect((await listEvents(db, 5)).map((event) => event.kind)).toEqual(["watchdog.started"]);
    expect(await runWatchdog({ db, sender: box.sender, owner: "owner@example.com", now: at(45) })).toEqual({ problems: 1, sent: 1 });
  });

  test("a held closing and a refused fall are both reported, an old one is not", async () => {
    await finished(1430);
    await recordEvent(db, { at: at(1400), kind: "gate.held", roleId: null, detail: { organisation: "acme" } });
    await recordEvent(db, { at: at(1420), kind: "publish.held", roleId: null, detail: { previousOpen: 10, nextOpen: 5 } });
    const found = await assess(db, at(1440));
    expect(found.problems.map((problem) => problem.kind)).toEqual(["held"]);
    expect(found.pulse.held).toHaveLength(2);
    expect((await assess(db, at(1440 + 24 * 60 + 1))).pulse.held).toEqual([]);
  });

  test("a published list that has not reached the site within the hour is a problem, once it is live it is not", async () => {
    await finished(100);
    await movePointer(db, "snapshots/a.json", at(0));
    const limit = NOT_LIVE_MILLISECONDS / 60000;
    expect((await assess(db, at(limit))).problems).toEqual([]);
    const stuck = await assess(db, at(limit + 1));
    expect(stuck.problems.map((problem) => problem.kind)).toEqual(["not-live"]);
    await recordEvent(db, { at: at(limit + 2), kind: "snapshot.live", roleId: null, detail: { key: "snapshots/a.json", seconds: 3700 } });
    expect((await assess(db, at(limit + 3))).problems).toEqual([]);
  });

  test("a live event for an older list does not clear a newer one", async () => {
    await finished(100);
    await movePointer(db, "snapshots/b.json", at(0));
    await recordEvent(db, { at: at(5), kind: "snapshot.live", roleId: null, detail: { key: "snapshots/a.json", seconds: 5 } });
    expect((await assess(db, at(70))).problems.map((problem) => problem.kind)).toEqual(["not-live"]);
  });
});

describe("what the owner is told", () => {
  test("a problem is emailed once, and said again only when it is a new one", async () => {
    const box = mailbox();
    const run = (minutes: number) => runWatchdog({ db, sender: box.sender, owner: "owner@example.com", now: at(minutes) });
    await recordEvent(db, { at: at(0), kind: "watchdog.started", roleId: null, detail: {} });
    expect(await run(40)).toEqual({ problems: 1, sent: 1 });
    expect(await run(45)).toEqual({ problems: 1, sent: 0 });
    expect(box.sent).toHaveLength(1);
    expect(box.sent[0]).toMatchObject({ to: "owner@example.com" });
    expect(box.sent[0]?.text).toContain("/status");
    expect(await run(26 * 60)).toEqual({ problems: 1, sent: 1 });
  });

  test("a failed send is tried again on the next run", async () => {
    let broken = true;
    const sender = { send: (): Promise<unknown> => (broken ? Promise.reject(new Error("down")) : Promise.resolve(1)) };
    const run = (minutes: number) => runWatchdog({ db, sender, owner: "owner@example.com", now: at(minutes) });
    await recordEvent(db, { at: at(0), kind: "watchdog.started", roleId: null, detail: {} });
    expect(await run(40)).toEqual({ problems: 1, sent: 0 });
    broken = false;
    expect(await run(45)).toEqual({ problems: 1, sent: 1 });
    expect((await listEvents(db, 50)).map((event) => event.kind)).toEqual(expect.arrayContaining(["watchdog.failed", "watchdog.alerted"]));
  });

  test("with no owner address or no sender the problem is recorded, not lost", async () => {
    await recordEvent(db, { at: at(0), kind: "watchdog.started", roleId: null, detail: {} });
    await runWatchdog({ db, sender: null, owner: null, now: at(40) });
    await runWatchdog({ db, sender: null, owner: null, now: at(55) });
    expect((await listEvents(db, 10)).filter((event) => event.kind === "watchdog.not-configured")).toHaveLength(1);
    const box = mailbox();
    expect(await runWatchdog({ db, sender: box.sender, owner: "owner@example.com", now: at(56) })).toEqual({ problems: 1, sent: 1 });
  });
});

describe("the public status page", () => {
  const assets = { fetch: (): Promise<Response> => Promise.resolve(new Response("<h1>__HEADING__</h1><div>__BODY__</div>")) };

  test("it shows the pulse in plain words, and says so when something is wrong", async () => {
    await recordEvent(db, { at: new Date(Date.now() - 3 * 3600000).toISOString(), kind: "watchdog.started", roleId: null, detail: {} });
    const response = await handleRequest(new Request("https://bci.jobs/status"), { assets, db, store: { put: () => Promise.resolve(), get: () => Promise.resolve(null) }, mail: null });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(html).toContain("<h1>Status</h1>");
    expect(html).toContain("Last collector run");
    expect(html).toContain("never finished a run");
  });

  test("when all is well it says so", async () => {
    await recordEvent(db, { at: new Date().toISOString(), kind: "collector.finished", roleId: null, detail: { read: 1, failed: 0, published: false } });
    const html = await (await handleRequest(new Request("https://bci.jobs/status"), { assets, db, store: { put: () => Promise.resolve(), get: () => Promise.resolve(null) }, mail: null })).text();
    expect(html).toContain("Everything is running as it should.");
    expect(html).toContain("0 minutes ago");
  });
});
