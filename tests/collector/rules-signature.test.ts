import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { forgetMarkersWhenRulesChange, readSources, writeSource } from "../../worker/sources.ts";
import { type Database } from "../../worker/database.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

describe("a source that answers not-modified is read again whenever the rules that tag its roles have changed", () => {
  let local: LocalDatabase;
  let db: Database;

  beforeAll(async () => {
    local = await openLocalDatabase("rules-signature");
    db = local.db;
  }, 60000);

  afterAll(async () => {
    await local.dispose();
  });

  async function mark(etag: string): Promise<void> {
    await writeSource(db, { organisationId: "acme", etag, checkedAt: "2026-12-01T06:00:00Z", lastOkAt: "2026-12-01T06:00:00Z", status: "applied", openCount: 3 });
  }

  async function etagOfAcme(): Promise<string | null> {
    return (await readSources(db)).get("acme")?.etag ?? null;
  }

  test("the first sight of the rules, and a change of them, clear every source's marker; the same rules again clear nothing", async () => {
    await mark("W/abc");
    expect(await forgetMarkersWhenRulesChange(db, "rules-one")).toBe(true);
    expect(await etagOfAcme()).toBeNull();
    await mark("W/def");
    expect(await forgetMarkersWhenRulesChange(db, "rules-one")).toBe(false);
    expect(await etagOfAcme()).toBe("W/def");
    expect(await forgetMarkersWhenRulesChange(db, "rules-two")).toBe(true);
    expect(await etagOfAcme()).toBeNull();
    expect((await readSources(db)).get("acme")).toMatchObject({ status: "applied", openCount: 3, checkedAt: "2026-12-01T06:00:00Z" });
  }, 60000);
});
