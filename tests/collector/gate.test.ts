import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type CatalogueEntry } from "../../src/core/catalogue.ts";
import { parseRoleDocument } from "../../src/core/parse.ts";
import { vendorOrigin } from "../../worker/adapters/vendor-hosts.ts";
import { type Posting } from "../../worker/adapters/types.ts";
import { type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { publishHeld } from "../../worker/gate.ts";
import { planSource } from "../../worker/lifecycle.ts";
import { type ObjectStore } from "../../worker/object-store.ts";
import { readPointer } from "../../worker/pointer.ts";
import { publishSnapshot } from "../../worker/snapshot.ts";
import { applyPlan, readOrganisationRoles, readTakenSlugs } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

const organisation: CatalogueEntry = { id: "acme", name: "Acme Neuro", country: "United States", segment: "Implants", site: null, admission: "company", kind: "company", modality: null, modalitySource: null, vendor: "greenhouse", token: "acme" };
const catalogue = [organisation];

function posting(index: number, change: Partial<Posting> = {}): Posting {
  return {
    sourceId: String(2000 + index),
    title: `Engineer ${index}`,
    place: "Austin, TX",
    remote: false,
    postedOn: "2026-11-20",
    changeStamp: null,
    applyUrl: `${vendorOrigin("greenhouse", "acme")}/acme/jobs/${2000 + index}`,
    descriptionHtml: `<p>Text ${index}</p>`,
    pay: null,
    ...change,
  };
}

function feed(count: number): Posting[] {
  return Array.from({ length: count }, (_, index) => posting(index));
}

function memoryStore(): ObjectStore & { readonly keys: () => string[] } {
  const objects = new Map<string, string>();
  return {
    put: (key, body) => Promise.resolve(objects.set(key, body)),
    get: (key) => Promise.resolve(objects.get(key) ?? null),
    keys: () => [...objects.keys()],
  };
}

let local: LocalDatabase;
let db: Database;

beforeAll(async () => {
  local = await openLocalDatabase("gate");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

async function read(postings: readonly Posting[], now: string): Promise<string> {
  const stored = await readOrganisationRoles(db, organisation.id);
  const plan = planSource({ organisation, now, stored, takenSlugs: await readTakenSlugs(db), postings });
  await applyPlan(db, organisation.id, plan);
  return plan.outcome;
}

describe("the publish gate", () => {
  test("a drop of exactly a fifth is allowed and a little more is held", () => {
    expect(publishHeld(100, 80)).toBe(false);
    expect(publishHeld(100, 79)).toBe(true);
    expect(publishHeld(0, 0)).toBe(false);
    expect(publishHeld(10, 12)).toBe(false);
  });
});

describe("a source read into the database and published", () => {
  const store = memoryStore();

  test("the first publish writes a snapshot, moves the pointer and records it", async () => {
    await read(feed(10), "2026-11-28T06:00:00Z");
    const result = await publishSnapshot(db, store, catalogue, "2026-11-28T06:01:00Z");
    expect(result).toMatchObject({ published: true, open: 10 });
    const pointer = await readPointer(db);
    expect(pointer.snapshotKey).toBe(result.published ? result.key : "");
    const document = parseRoleDocument(JSON.parse((await store.get(pointer.snapshotKey ?? "")) ?? "null"));
    expect(document.roles).toHaveLength(10);
    expect(document.organisations.map((entry) => entry.id)).toEqual(["acme"]);
    expect((await listEvents(db, 50)).some((event) => event.kind === "snapshot.published")).toBe(true);
  });

  test("a read that changes nothing publishes nothing, though every role is confirmed again", async () => {
    await read(feed(10), "2026-11-28T06:30:00Z");
    const before = await readPointer(db);
    expect(await publishSnapshot(db, store, catalogue, "2026-11-28T06:31:00Z")).toMatchObject({ published: false, reason: "unchanged" });
    expect(await readPointer(db)).toEqual(before);
    expect(store.keys()).toHaveLength(1);
  });

  test("a changed role publishes a new snapshot and the old one is kept", async () => {
    const changed = feed(10);
    changed[2] = posting(2, { title: "Principal Engineer 2" });
    await read(changed, "2026-11-28T07:00:00Z");
    const result = await publishSnapshot(db, store, catalogue, "2026-11-28T07:01:00Z");
    expect(result.published).toBe(true);
    expect(store.keys()).toHaveLength(2);
    const pointer = await readPointer(db);
    expect(pointer.previousKey).not.toBeNull();
  });

  test("an empty feed read twice closes nothing and publishes nothing", async () => {
    const before = await readPointer(db);
    expect(await read([], "2026-11-28T08:00:00Z")).toBe("applied");
    expect(await read([], "2026-11-28T08:30:00Z")).toBe("held");
    expect(await publishSnapshot(db, store, catalogue, "2026-11-28T08:31:00Z")).toMatchObject({ published: false, reason: "unchanged" });
    expect(await readPointer(db)).toEqual(before);
    expect((await listEvents(db, 200)).some((event) => event.kind === "gate.held")).toBe(true);
  });

  test("a roles table that lost most of its open roles is not published, whatever the reads said", async () => {
    await db.prepare("UPDATE roles SET closed_on = '2026-11-28', record = json_set(record, '$.closedOn', '2026-11-28') WHERE id IN (SELECT id FROM roles ORDER BY id LIMIT 5)").run();
    const before = await readPointer(db);
    expect(await publishSnapshot(db, store, catalogue, "2026-11-28T09:00:00Z")).toMatchObject({ published: false, reason: "held", open: 5 });
    expect(await readPointer(db)).toEqual(before);
    expect((await listEvents(db, 200)).some((event) => event.kind === "publish.held")).toBe(true);
  });
});
