import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { NothingToRevertError, movePointer, readPointer, revertPointer } from "../../worker/pointer.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

let local: LocalDatabase;
let db: Database;

beforeAll(async () => {
  local = await openLocalDatabase("collector");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

async function tableNames(): Promise<string[]> {
  const rows = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'd1_%' ORDER BY name").all();
  return rows.results.map((row) => (typeof row === "object" && row !== null && "name" in row ? String(row.name) : ""));
}

describe("the local database the collector writes to", () => {
  test("the migrations make the roles, events, pointer, sources, subscribers, visits, applies, seen postings, sightings, lab posts and shadow tables", async () => {
    expect(await tableNames()).toEqual(["applies", "events", "lab_posts", "pointer", "roles", "seen_postings", "shadow_items", "shadow_reads", "sightings", "sources", "subscribers", "visits"]);
  });

  test("a role's slug is unique, so two records cannot share an address", async () => {
    const insert = (id: string): Promise<unknown> =>
      db.prepare("INSERT INTO roles (id, organisation_id, slug, listed_on, confirmed_open_at, updated_at, record) VALUES (?, 'acme', 'same', '2026-11-28', '2026-11-28T06:00:00Z', '2026-11-28T06:00:00Z', '{}')").bind(id).run();
    await insert("one");
    await expect(insert("two")).rejects.toThrow();
  });
});

describe("the published snapshot pointer", () => {
  test("starts empty, moves to a snapshot and remembers the one before it", async () => {
    expect((await readPointer(db)).snapshotKey).toBeNull();
    await movePointer(db, "snapshots/a.json", "2026-11-28T07:00:00Z");
    await movePointer(db, "snapshots/b.json", "2026-11-28T07:05:00Z");
    expect(await readPointer(db)).toEqual({ snapshotKey: "snapshots/b.json", previousKey: "snapshots/a.json", movedAt: "2026-11-28T07:05:00Z" });
  });

  test("going back swaps the two, and every move leaves an event", async () => {
    await revertPointer(db, "2026-11-28T07:06:00Z");
    expect(await readPointer(db)).toEqual({ snapshotKey: "snapshots/a.json", previousKey: "snapshots/b.json", movedAt: "2026-11-28T07:06:00Z" });
    const moves = (await listEvents(db, 20)).filter((event) => event.kind.startsWith("snapshot."));
    expect(moves.map((event) => event.kind)).toEqual(["snapshot.reverted", "snapshot.moved", "snapshot.moved"]);
    expect(moves[0]?.detail).toEqual({ to: "snapshots/a.json", from: "snapshots/b.json" });
  });

  test("going back with nothing before is refused and nothing moves", async () => {
    const fresh = await openLocalDatabase("collector-fresh");
    try {
      await expect(revertPointer(fresh.db, "2026-11-28T08:00:00Z")).rejects.toThrow(NothingToRevertError);
      expect((await readPointer(fresh.db)).snapshotKey).toBeNull();
      expect(await listEvents(fresh.db, 5)).toEqual([]);
    } finally {
      await fresh.dispose();
    }
  }, 60000);
});
