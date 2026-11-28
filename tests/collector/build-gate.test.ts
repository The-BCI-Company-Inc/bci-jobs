import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Database } from "../../worker/database.ts";
import { MAX_BUILDS_PER_DAY, buildDue } from "../../worker/build-gate.ts";
import { recordEvent } from "../../worker/events.ts";
import { movePointer } from "../../worker/pointer.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

let local: LocalDatabase;
let db: Database;

beforeAll(async () => {
  local = await openLocalDatabase("build-gate");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

const minutes = (count: number): string => new Date(Date.parse("2026-11-28T06:00:00Z") + count * 60000).toISOString();

async function requested(at: string, key: string, kind = "build.requested"): Promise<void> {
  await recordEvent(db, { at, kind, roleId: null, detail: { key } });
}

describe("builds are asked for only when needed", () => {
  test("with no snapshot there is nothing to build", async () => {
    expect(await buildDue(db, minutes(0))).toEqual({ due: false, reason: "no-snapshot" });
  });

  test("a new snapshot is due, once it has been requested it is not asked for again", async () => {
    await movePointer(db, "snapshots/a.json", minutes(1));
    expect(await buildDue(db, minutes(2))).toEqual({ due: true, key: "snapshots/a.json" });
    await requested(minutes(2), "snapshots/a.json");
    expect(await buildDue(db, minutes(30))).toEqual({ due: false, reason: "already-requested" });
  });

  test("a second snapshot waits until fifteen minutes after the last request", async () => {
    await movePointer(db, "snapshots/b.json", minutes(5));
    expect(await buildDue(db, minutes(16))).toEqual({ due: false, reason: "too-soon" });
    expect(await buildDue(db, minutes(17))).toEqual({ due: true, key: "snapshots/b.json" });
  });

  test("a failed request is tried again after five minutes, not fifteen", async () => {
    await requested(minutes(20), "snapshots/b.json", "build.request-failed");
    expect(await buildDue(db, minutes(24))).toEqual({ due: false, reason: "too-soon" });
    expect(await buildDue(db, minutes(25))).toEqual({ due: true, key: "snapshots/b.json" });
  });

  test("a snapshot already live is not built again", async () => {
    await requested(minutes(40), "snapshots/b.json", "snapshot.live");
    expect(await buildDue(db, minutes(60))).toEqual({ due: false, reason: "already-live" });
  });

  test("no more than the daily limit of builds in a day", async () => {
    await movePointer(db, "snapshots/c.json", minutes(70));
    for (let index = 0; index < MAX_BUILDS_PER_DAY; index += 1) {
      await requested(minutes(100 + index), `snapshots/old-${index}.json`);
    }
    expect(await buildDue(db, minutes(1000))).toEqual({ due: false, reason: "daily-limit" });
    expect(await buildDue(db, minutes(100 + 24 * 60 + MAX_BUILDS_PER_DAY + 1))).toEqual({ due: true, key: "snapshots/c.json" });
  });
});
