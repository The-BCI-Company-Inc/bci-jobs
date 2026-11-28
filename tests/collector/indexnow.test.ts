import { describe, expect, test } from "vitest";
import { INDEXNOW_KEY } from "../../src/core/site.ts";
import { adapterFor } from "../../worker/adapters/index.ts";
import { type CatalogueEntry } from "../../src/core/catalogue.ts";
import { collect, type CollectContext } from "../../worker/collect.ts";
import { PoliteClient, type Clock, type TransportResponse } from "../../worker/conduct.ts";
import { listEvents } from "../../worker/events.ts";
import { changedSlicePaths, confirmLive } from "../../worker/live.ts";
import { readPointer } from "../../worker/pointer.ts";
import { openLocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "./memory-store.ts";

const bamboo: CatalogueEntry = { id: "birch", name: "Birch Medical", country: "United States", segment: "Devices", site: null, admission: "company", kind: "company", window: "full", cadence: "frequent", modality: null, modalitySource: null, vendor: "bamboohr", token: "birch" };

describe("which slice pages are announced", () => {
  const A = "/jobs/modality/eeg/|6|2026-11-20T00:00:00Z";
  const B = "/jobs/employer/acme/|5|2026-11-19T00:00:00Z";

  test("a new slice, a slice whose count or last change moved, and a slice that no longer exists are announced; an unchanged one is not", () => {
    expect(changedSlicePaths([], [A, B])).toEqual(["/jobs/modality/eeg/", "/jobs/employer/acme/"]);
    expect(changedSlicePaths([A, B], [A, B])).toEqual([]);
    expect(changedSlicePaths([A, B], ["/jobs/modality/eeg/|7|2026-11-20T00:00:00Z", B])).toEqual(["/jobs/modality/eeg/"]);
    expect(changedSlicePaths([A, B], ["/jobs/modality/eeg/|6|2026-11-27T00:00:00Z", B])).toEqual(["/jobs/modality/eeg/"]);
    expect(changedSlicePaths([A, B], [A])).toEqual(["/jobs/employer/acme/"]);
  });
});

describe("a ping the service refuses is said so, and is tried again at the next publish", () => {
  test("a 429 is a failure with its answer, not a ping, and the slices stay unannounced", async () => {
    const clean = await openLocalDatabase("indexnow-refused");
    try {
      const store = memoryStore();
      const url = adapterFor("bamboohr")?.listUrl("birch") ?? "";
      const client = (): PoliteClient => new PoliteClient({ now: () => 0, sleep: () => Promise.resolve() }, (address): Promise<TransportResponse> => Promise.resolve({ status: address === url ? 200 : 404, header: () => null, text: () => Promise.resolve(address === url ? JSON.stringify({ result: [{ id: "1", jobOpeningName: "Technician", location: { city: "Boston", state: "MA" } }] }) : "") }));
      await collect({ db: clean.db, store, catalogue: [bamboo], makeClient: client, requestBuild: null, confirmLive: null, labs: null }, "2026-11-28T11:00:00Z");
      const key = (await readPointer(clean.db)).snapshotKey;
      const assets = { fetch: (): Promise<Response> => Promise.resolve(new Response(JSON.stringify({ snapshotKey: key, slices: [{ path: "/jobs/modality/eeg/", count: 5, lastmod: "2026-11-20T00:00:00Z" }] }), { status: 200 })) };
      const refuse = (): Promise<{ status: number; text(): Promise<string> }> => Promise.resolve({ status: 429, text: () => Promise.resolve("Too Many Requests") });
      expect(await confirmLive({ db: clean.db, assets, indexNow: refuse }, "2026-11-28T11:04:00Z")).toBe("live");
      const events = await listEvents(clean.db, 50);
      expect(events.some((entry) => entry.kind === "indexnow.pinged")).toBe(false);
      expect(events.find((entry) => entry.kind === "indexnow.failed")?.detail).toMatchObject({ status: 429, reason: "Too Many Requests" });
    } finally {
      await clean.dispose();
    }
  }, 60000);
});

describe("the ping that follows a publish", () => {
  const clock: Clock = { now: () => 0, sleep: () => Promise.resolve() };

  test("names the slice pages that appeared, then only the ones that changed after the next publish", async () => {
    const clean = await openLocalDatabase("indexnow-slices");
    try {
      const store = memoryStore();
      const url = adapterFor("bamboohr")?.listUrl("birch") ?? "";
      const jobs = (titles: readonly string[]): unknown => ({ result: titles.map((title, index) => ({ id: String(index + 1), jobOpeningName: title, location: { city: "Boston", state: "MA" } })) });
      const body: unknown = jobs(["Technician"]);
      const makeClient = (): PoliteClient => new PoliteClient(clock, (address): Promise<TransportResponse> => Promise.resolve({ status: address === url ? 200 : 404, header: () => null, text: () => Promise.resolve(address === url ? JSON.stringify(body) : "") }));
      const context: CollectContext = { db: clean.db, store, catalogue: [bamboo], makeClient, requestBuild: null, confirmLive: null, labs: null };
      const bodies: string[] = [];
      const indexNow = (_address: string, sent: string | null): Promise<{ status: number; text(): Promise<string> }> => {
        bodies.push(sent ?? "");
        return Promise.resolve({ status: 200, text: () => Promise.resolve("") });
      };
      const building = (stamps: readonly unknown[]) => ({ fetch: (): Promise<Response> => Promise.resolve(new Response(JSON.stringify({ snapshotKey: pointerKey, slices: stamps }), { status: 200 })) });
      let pointerKey: string | null = null;

      await collect(context, "2026-11-28T11:00:00Z");
      pointerKey = (await readPointer(clean.db)).snapshotKey;
      const first = [{ path: "/jobs/modality/eeg/", count: 5, lastmod: "2026-11-20T00:00:00Z" }, { path: "/jobs/employer/acme/", count: 5, lastmod: "2026-11-19T00:00:00Z" }];
      expect(await confirmLive({ db: clean.db, assets: building(first), indexNow }, "2026-11-28T11:04:00Z")).toBe("live");
      expect(bodies[0]).toContain("https://bci.jobs/jobs/modality/eeg/");
      expect(bodies[0]).toContain("https://bci.jobs/jobs/employer/acme/");
      expect(bodies[0]).toContain(INDEXNOW_KEY);

      await clean.db.prepare("DELETE FROM events WHERE kind = 'snapshot.live'").run();
      const second = [{ path: "/jobs/modality/eeg/", count: 6, lastmod: "2026-11-28T00:00:00Z" }, first[1]];
      expect(await confirmLive({ db: clean.db, assets: building(second), indexNow }, "2026-11-28T11:20:00Z")).toBe("live");
      expect(bodies[1]).toContain("https://bci.jobs/jobs/modality/eeg/");
      expect(bodies[1]).not.toContain("https://bci.jobs/jobs/employer/acme/");

      await clean.db.prepare("DELETE FROM events WHERE kind = 'snapshot.live'").run();
      expect(await confirmLive({ db: clean.db, assets: building([second[0]]), indexNow }, "2026-11-28T11:40:00Z")).toBe("live");
      expect(bodies[2]).toContain("https://bci.jobs/jobs/employer/acme/");
      expect(bodies[2]).not.toContain("https://bci.jobs/jobs/modality/eeg/");

      expect((await listEvents(clean.db, 100)).filter((entry) => entry.kind === "indexnow.pinged")).toHaveLength(3);
    } finally {
      await clean.dispose();
    }
  }, 60000);
});
