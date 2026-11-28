import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type CatalogueEntry } from "../../src/core/catalogue.ts";
import { INDEXNOW_KEY } from "../../src/core/site.ts";
import { adapterFor } from "../../worker/adapters/index.ts";
import { vendorOrigin } from "../../worker/adapters/vendor-hosts.ts";
import { collect, LOCK_NAME, MAX_DETAILS_PER_RUN, type CollectContext } from "../../worker/collect.ts";
import { PoliteClient, type Clock, type TransportResponse } from "../../worker/conduct.ts";
import { type Database } from "../../worker/database.ts";
import { DATASET_KEYS } from "../../worker/datasets.ts";
import { requestBuild } from "../../worker/deploy-hook.ts";
import { listEvents, recordEvent } from "../../worker/events.ts";
import { confirmLive } from "../../worker/live.ts";
import { readPointer } from "../../worker/pointer.ts";
import { handleRequest } from "../../worker/serve.ts";
import { readOrganisationRoles } from "../../worker/store.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";
import { type ObjectStore } from "../../worker/object-store.ts";
import { memoryStore } from "./memory-store.ts";

const SCHEME = "https";
const HOOK = `${SCHEME}://example.com/hook`;

const acme: CatalogueEntry = { id: "acme", name: "Acme Neuro", country: "United States", segment: "Implants", site: null, admission: "company", kind: "company", window: "full", cadence: "frequent", modality: null, modalitySource: null, vendor: "greenhouse", token: "acme" };
const bamboo: CatalogueEntry = { id: "birch", name: "Birch Medical", country: "United States", segment: "Devices", site: null, admission: "company", kind: "company", window: "full", cadence: "frequent", modality: null, modalitySource: null, vendor: "bamboohr", token: "birch" };

interface Answer {
  readonly status: number;
  readonly body?: string;
  readonly etag?: string;
}

class Internet {
  readonly answers = new Map<string, Answer>();
  readonly calls: string[] = [];
  private elapsed = 0;

  readonly clock: Clock = {
    now: () => this.elapsed,
    sleep: (milliseconds) => {
      this.elapsed += milliseconds;
      return Promise.resolve();
    },
  };

  client(): PoliteClient {
    return new PoliteClient(this.clock, (url, headers): Promise<TransportResponse> => {
      this.calls.push(url);
      const answer = this.answers.get(url) ?? { status: 404 };
      if (answer.etag !== undefined && headers["If-None-Match"] === answer.etag) {
        return Promise.resolve({ status: 304, header: () => null, text: () => Promise.resolve("") });
      }
      return Promise.resolve({ status: answer.status, header: (name) => (name.toLowerCase() === "etag" ? (answer.etag ?? null) : null), text: () => Promise.resolve(answer.body ?? "") });
    });
  }

  serve(url: string, body: unknown, status = 200): void {
    this.answers.set(url, { status, body: typeof body === "string" ? body : JSON.stringify(body) });
  }
}

function greenhouseJob(index: number, updated = "2026-11-25T09:00:00-05:00"): Record<string, unknown> {
  return { id: 7000 + index, title: `Neural Engineer ${index}`, location: { name: "Austin, TX" }, first_published: "2026-11-20T10:00:00-05:00", updated_at: updated, absolute_url: `${vendorOrigin("greenhouse", "acme")}/acme/jobs/${7000 + index}` };
}

function listUrl(organisation: CatalogueEntry): string {
  return adapterFor(organisation.vendor)?.listUrl(organisation.token) ?? "";
}

function detailUrl(index: number): string {
  return `${vendorOrigin("greenhouse", "acme")}/v1/boards/acme/jobs/${7000 + index}`;
}

let local: LocalDatabase;
let db: Database;

beforeAll(async () => {
  local = await openLocalDatabase("serve");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

function context(internet: Internet, store: ObjectStore, catalogue: readonly CatalogueEntry[], builds: string[] = []): CollectContext {
  return {
    db,
    store,
    catalogue,
    makeClient: () => internet.client(),
    requestBuild: async (now, key) => {
      builds.push(now);
      await recordEvent(db, { at: now, kind: "build.requested", roleId: null, detail: { key } });
    },
    confirmLive: null,
    labs: null,
  };
}

async function kinds(): Promise<string[]> {
  return (await listEvents(db, 500)).map((entry) => entry.kind);
}

describe("one run of the collector", () => {
  const internet = new Internet();
  const store = memoryStore();
  const builds: string[] = [];
  const T0 = "2026-11-28T06:00:00Z";

  test("reads every due source, writes roles with their text, publishes, and asks for a build", async () => {
    internet.serve(listUrl(acme), { jobs: [greenhouseJob(1), greenhouseJob(2)] });
    internet.serve(detailUrl(1), { content: "&lt;p&gt;Build implants.&lt;/p&gt;" });
    internet.serve(detailUrl(2), { content: "&lt;p&gt;Test implants.&lt;/p&gt;" });
    internet.serve(listUrl(bamboo), { result: [{ id: "31", jobOpeningName: "Technician", location: { city: "Boston", state: "MA" } }] });
    const run = await collect(context(internet, store, [acme, bamboo], builds), T0);
    expect(run.skipped).toBe(false);
    expect(run.reports.map((report) => report.result).sort()).toEqual(["applied", "applied"]);
    expect(run.published).toMatchObject({ published: true, open: 3 });
    expect(builds).toEqual([T0]);
    expect(store.keys()).toEqual(expect.arrayContaining([DATASET_KEYS.roles, DATASET_KEYS.events]));
    const roles = await readOrganisationRoles(db, "acme");
    expect(roles).toHaveLength(2);
    expect(roles[0]?.role.description[0]?.kind).toBe("paragraph");
    expect(JSON.stringify(roles[0]?.role.description)).toContain("implants");
    expect(roles.every((entry) => entry.changeStamp === "2026-11-25T09:00:00-05:00")).toBe(true);
    expect((await readPointer(db)).snapshotKey).not.toBeNull();
  });

  test("every host is asked for robots.txt first", () => {
    const robots = internet.calls.filter((url) => url.endsWith("/robots.txt"));
    expect(robots).toHaveLength(2);
    expect(internet.calls.indexOf(robots[0] ?? "")).toBeLessThan(internet.calls.indexOf(listUrl(acme)));
  });

  test("a second tick a few minutes later reads nothing and publishes nothing", async () => {
    const before = internet.calls.length;
    const run = await collect(context(internet, store, [acme, bamboo], builds), "2026-11-28T06:05:00Z");
    expect(run.reports).toEqual([]);
    expect(internet.calls.length).toBe(before);
    expect(builds).toHaveLength(1);
  });

  test("half an hour later the list is read again but the text is fetched only for roles that changed", async () => {
    internet.serve(listUrl(acme), { jobs: [greenhouseJob(1), greenhouseJob(2, "2026-11-28T05:00:00-05:00")] });
    const before = internet.calls.filter((url) => url.includes("/jobs/70")).length;
    await collect(context(internet, store, [acme, bamboo], builds), "2026-11-28T06:35:00Z");
    const details = internet.calls.filter((url) => url.includes("/v1/boards/acme/jobs/70")).length - before;
    expect(details).toBe(1);
  });

  test("a source that is down is recorded, its roles stay open, and nothing is counted against them", async () => {
    internet.serve(listUrl(acme), "oops", 500);
    await collect(context(internet, store, [acme, bamboo], builds), "2026-11-28T07:10:00Z");
    expect(await kinds()).toContain("source.failed");
    const roles = await readOrganisationRoles(db, "acme");
    expect(roles.every((entry) => entry.role.closedOn === null && entry.misses === 0)).toBe(true);
  });

  test("a feed that goes empty twice is held, not closed, and no new snapshot is published", async () => {
    internet.serve(listUrl(acme), { jobs: [] });
    const pointer = await readPointer(db);
    await collect(context(internet, store, [acme, bamboo], builds), "2026-11-28T07:45:00Z");
    await collect(context(internet, store, [acme, bamboo], builds), "2026-11-28T08:20:00Z");
    const roles = await readOrganisationRoles(db, "acme");
    expect(roles.every((entry) => entry.role.closedOn === null)).toBe(true);
    expect(await kinds()).toContain("gate.held");
    expect((await readPointer(db)).snapshotKey).toBe(pointer.snapshotKey);
  });
});

describe("hosts that say stop", () => {
  test("a 403 or 429 stops that host for the run, and its source is recorded as failed", async () => {
    const internet = new Internet();
    internet.serve(listUrl(bamboo), "no", 429);
    const run = await collect(context(internet, memoryStore(), [bamboo], []), "2026-11-28T10:00:00Z");
    expect(run.reports[0]?.result).toBe("failed");
    expect(await kinds()).toContain("host.stopped");
  });
});

describe("a BambooHR opening is completed from its own page", () => {
  test("the text, the true posting date and the pay come from the detail, and the list is not re-read in detail", async () => {
    const internet = new Internet();
    internet.serve(listUrl(bamboo), { result: [{ id: "31", jobOpeningName: "Technician", location: { city: "Boston", state: "MA" } }] });
    const detail = `${vendorOrigin("bamboohr", "birch")}/careers/31/detail`;
    internet.serve(detail, { result: { jobOpening: { description: "<p>Calibrate.</p>", datePosted: "2026-09-16", compensation: "Range: $60,000 - $80,000" } } });
    const clean = await openLocalDatabase("serve-bamboo");
    try {
      const fresh: CollectContext = { ...context(internet, memoryStore(), [bamboo]), db: clean.db };
      await collect(fresh, "2026-11-29T06:00:00Z");
      const [stored] = await readOrganisationRoles(clean.db, "birch");
      expect(stored?.role).toMatchObject({ listedOn: "2026-09-16", pay: "Range: $60,000 - $80,000" });
      expect(JSON.stringify(stored?.role.description)).toContain("Calibrate");
      await collect(fresh, "2026-11-29T07:00:00Z");
      expect(internet.calls.filter((url) => url === detail)).toHaveLength(1);
    } finally {
      await clean.dispose();
    }
  }, 120000);
});

describe("the text is limited per run", () => {
  test("only so many texts are fetched in one run, and the rest wait for the next", async () => {
    const internet = new Internet();
    const many = MAX_DETAILS_PER_RUN + 10;
    internet.serve(listUrl(acme), { jobs: Array.from({ length: many }, (_, index) => greenhouseJob(index)) });
    for (let index = 0; index < many; index += 1) {
      internet.serve(detailUrl(index), { content: `&lt;p&gt;Text ${index}&lt;/p&gt;` });
    }
    const clean = await openLocalDatabase("serve-budget");
    try {
      const fresh: CollectContext = { ...context(internet, memoryStore(), [acme]), db: clean.db };
      await collect(fresh, "2026-11-29T06:00:00Z");
      const first = await readOrganisationRoles(clean.db, "acme");
      expect(first.filter((entry) => entry.role.description.length > 0)).toHaveLength(MAX_DETAILS_PER_RUN);
      await collect(fresh, "2026-11-29T07:00:00Z");
      const second = await readOrganisationRoles(clean.db, "acme");
      expect(second.filter((entry) => entry.role.description.length > 0)).toHaveLength(many);
    } finally {
      await clean.dispose();
    }
  }, 120000);
});

describe("a list the source says has not changed", () => {
  test("is still read in full while some roles wait for their text", async () => {
    const internet = new Internet();
    const many = MAX_DETAILS_PER_RUN + 10;
    internet.answers.set(listUrl(acme), { status: 200, body: JSON.stringify({ jobs: Array.from({ length: many }, (_, index) => greenhouseJob(index)) }), etag: '"v1"' });
    for (let index = 0; index < many; index += 1) {
      internet.serve(detailUrl(index), { content: `&lt;p&gt;Text ${index}&lt;/p&gt;` });
    }
    const clean = await openLocalDatabase("serve-etag");
    try {
      const fresh: CollectContext = { ...context(internet, memoryStore(), [acme]), db: clean.db };
      await collect(fresh, "2026-11-29T06:00:00Z");
      await collect(fresh, "2026-11-29T07:00:00Z");
      const roles = await readOrganisationRoles(clean.db, "acme");
      expect(roles.filter((entry) => entry.role.description.length > 0)).toHaveLength(many);
    } finally {
      await clean.dispose();
    }
  }, 120000);

  test("is skipped once every role has its text", async () => {
    const internet = new Internet();
    internet.answers.set(listUrl(acme), { status: 200, body: JSON.stringify({ jobs: [greenhouseJob(1)] }), etag: '"v1"' });
    internet.serve(detailUrl(1), { content: "&lt;p&gt;Text&lt;/p&gt;" });
    const clean = await openLocalDatabase("serve-etag-done");
    try {
      const fresh: CollectContext = { ...context(internet, memoryStore(), [acme]), db: clean.db };
      await collect(fresh, "2026-11-29T06:00:00Z");
      const second = await collect(fresh, "2026-11-29T07:00:00Z");
      expect(second.reports.map((report) => report.result)).toEqual(["not-modified"]);
    } finally {
      await clean.dispose();
    }
  }, 120000);
});

describe("the open data files", () => {
  test("are built by the first run even when it publishes nothing new, and not rebuilt while they exist and nothing is published", async () => {
    const internet = new Internet();
    internet.serve(listUrl(bamboo), { result: [] });
    const clean = await openLocalDatabase("serve-data");
    try {
      const store = memoryStore();
      const fresh: CollectContext = { ...context(internet, store, [bamboo]), db: clean.db };
      await collect(fresh, "2026-11-29T06:00:00Z");
      expect(store.keys()).toEqual(expect.arrayContaining([DATASET_KEYS.roles]));
      const before = await store.get(DATASET_KEYS.roles);
      await store.put(DATASET_KEYS.roles, "marker");
      await collect(fresh, "2026-11-29T07:00:00Z");
      expect(await store.get(DATASET_KEYS.roles)).toBe("marker");
      expect(before).not.toBe("marker");
    } finally {
      await clean.dispose();
    }
  }, 120000);
});

describe("two runs never read at once", () => {
  test("a run that finds the lock held is skipped, and a lock older than the longest run is taken over", async () => {
    const clean = await openLocalDatabase("serve-lock");
    try {
      const internet = new Internet();
      internet.serve(listUrl(bamboo), { result: [] });
      const ctx: CollectContext = { ...context(internet, memoryStore(), [bamboo]), db: clean.db };
      await clean.db.prepare("UPDATE pointer SET snapshot_key = 'running', moved_at = ? WHERE name = ?").bind("2026-11-28T06:00:00Z", LOCK_NAME).run();
      expect((await collect(ctx, "2026-11-28T06:05:00Z")).skipped).toBe(true);
      expect(internet.calls).toEqual([]);
      expect((await collect(ctx, "2026-11-28T06:30:00Z")).skipped).toBe(false);
      expect((await collect(ctx, "2026-11-28T06:31:00Z")).skipped).toBe(false);
    } finally {
      await clean.dispose();
    }
  }, 60000);
});

describe("the build request", () => {
  test("an accepted request is recorded with the build's id, and a refused or failed one is recorded as failed", async () => {
    const ok = await requestBuild(HOOK, () => Promise.resolve({ status: 200, text: () => Promise.resolve(JSON.stringify({ result: { build_uuid: "abc" } })) }), "2026-11-28T06:00:00Z", "k");
    expect(ok).toMatchObject({ kind: "build.requested", detail: { build: "abc" } });
    const refused = await requestBuild(HOOK, () => Promise.resolve({ status: 403, text: () => Promise.resolve("") }), "2026-11-28T06:00:00Z", "k");
    expect(refused).toMatchObject({ kind: "build.request-failed", detail: { status: 403 } });
    const broken = await requestBuild(HOOK, () => Promise.reject(new Error("offline")), "2026-11-28T06:00:00Z", "k");
    expect(broken).toMatchObject({ kind: "build.request-failed", detail: { reason: "offline" } });
  });
});

describe("what visitors are served", () => {
  const ORIGIN = `${SCHEME}://bci.jobs`;
  const store = memoryStore();
  const assets = { fetch: (request: Request): Promise<Response> => Promise.resolve(new Response(`asset ${new URL(request.url).pathname}`, { status: new URL(request.url).pathname === "/missing/" ? 404 : 200 })) };
  let slug = "";

  test("before anything is published there is no snapshot", async () => {
    const clean = await openLocalDatabase("serve-http");
    try {
      const response = await handleRequest(new Request(`${ORIGIN}/snapshot.json`), { assets, db: clean.db, store, mail: null });
      expect(response.status).toBe(404);
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("the published snapshot is served uncached, with its key", async () => {
    const internet = new Internet();
    internet.serve(listUrl(bamboo), { result: [{ id: "31", jobOpeningName: "Technician", location: { city: "Boston", state: "MA" } }, { id: "32", jobOpeningName: "Engineer", location: { city: "Boston", state: "MA" } }] });
    await collect(context(internet, store, [bamboo]), "2026-11-28T11:00:00Z");
    const response = await handleRequest(new Request(`${ORIGIN}/snapshot.json`), { assets, db, store, mail: null });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-snapshot-key")).toBe((await readPointer(db)).snapshotKey);
    slug = (await readOrganisationRoles(db, "birch"))[0]?.role.slug ?? "";
    expect(slug).not.toBe("");
  });

  test("an open role's page is the asset, a closed role's page answers 410 with the same page, and a page that was never built still answers 410", async () => {
    expect((await handleRequest(new Request(`${ORIGIN}/role/${slug}/`), { assets, db, store, mail: null })).status).toBe(200);
    await db.prepare("UPDATE roles SET closed_on = '2026-11-28' WHERE slug = ?").bind(slug).run();
    const gone = await handleRequest(new Request(`${ORIGIN}/role/${slug}/`), { assets, db, store, mail: null });
    expect(gone.status).toBe(410);
    expect(await gone.text()).toContain("asset /role/");
    expect(gone.headers.get("x-robots-tag")).toBe("noindex");
    const unbuilt: typeof assets = { fetch: () => Promise.resolve(new Response("nope", { status: 404 })) };
    const bare = await handleRequest(new Request(`${ORIGIN}/role/${slug}/`), { assets: unbuilt, db, store, mail: null });
    expect(bare.status).toBe(410);
    expect(await bare.text()).toContain("This role has closed");
    expect((await handleRequest(new Request(`${ORIGIN}/role/${slug}/`, { method: "HEAD" }), { assets, db, store, mail: null })).status).toBe(410);
  });

  test("a closed role's page, if it is still the built one, is served without its job markup", async () => {
    const withMarkup = { fetch: (): Promise<Response> => Promise.resolve(new Response('<h1>Role</h1><script type="application/ld+json">{"@type":"JobPosting"}</script><p>Text</p>', { status: 200 })) };
    const gone = await handleRequest(new Request(`${ORIGIN}/role/${slug}/`), { assets: withMarkup, db, store, mail: null });
    expect(gone.status).toBe(410);
    const text = await gone.text();
    expect(text).toContain("<p>Text</p>");
    expect(text).not.toContain("JobPosting");
  });

  test("a slice page that was built is served, and one that no longer is built returns the list", async () => {
    const built = { fetch: (request: Request): Promise<Response> => Promise.resolve(new Response(`slice ${new URL(request.url).pathname}`, { status: new URL(request.url).pathname === "/jobs/modality/eeg/" ? 200 : 404 })) };
    const live = await handleRequest(new Request(`${ORIGIN}/jobs/modality/eeg/`), { assets: built, db, store, mail: null });
    expect(live.status).toBe(200);
    expect(await live.text()).toBe("slice /jobs/modality/eeg/");
    const gone = await handleRequest(new Request(`${ORIGIN}/jobs/employer/shrunk/`), { assets: built, db, store, mail: null });
    expect(gone.status).toBe(301);
    expect(gone.headers.get("location")).toBe("/");
    const nonsense = await handleRequest(new Request(`${ORIGIN}/jobs/anything/at/all/`), { assets: built, db, store, mail: null });
    expect(nonsense.status).toBe(404);
  });

  test("an address that is not a role goes to the assets, and a role that is unknown is the assets' 404", async () => {
    expect(await (await handleRequest(new Request(`${ORIGIN}/about/`), { assets, db, store, mail: null })).text()).toBe("asset /about/");
    expect((await handleRequest(new Request(`${ORIGIN}/role/no-such-role/`), { assets, db, store, mail: null })).status).toBe(200);
  });
});

describe("a published snapshot becomes live", () => {
  const ORIGIN = `${SCHEME}://bci.jobs`;

  function assetsServing(key: string | null): { fetch(request: Request): Promise<Response> } {
    return { fetch: () => Promise.resolve(new Response(JSON.stringify({ snapshotKey: key }), { status: 200 })) };
  }

  test("the build still shows an older snapshot: not yet, and nothing is pinged", async () => {
    const pings: string[] = [];
    const result = await confirmLive({ db, assets: assetsServing("snapshots/old.json"), indexNow: (_url, body) => { pings.push(body ?? ""); return Promise.resolve({ status: 200, text: () => Promise.resolve("") }); } }, "2026-11-28T12:00:00Z");
    expect(result).toBe("not-yet");
    expect(pings).toEqual([]);
  });

  test("the build shows the published snapshot: it is live once, with the seconds it took, and the changed pages are pinged", async () => {
    const pointer = await readPointer(db);
    const bodies: string[] = [];
    const indexNow = (_url: string, body: string | null): Promise<{ status: number; text(): Promise<string> }> => {
      bodies.push(body ?? "");
      return Promise.resolve({ status: 200, text: () => Promise.resolve("") });
    };
    await recordEvent(db, { at: "2026-11-28T11:00:30Z", kind: "role.first-seen", roleId: "birch:bamboohr:32", detail: { organisation: "birch" } });
    expect(await confirmLive({ db, assets: assetsServing(pointer.snapshotKey), indexNow }, "2026-11-28T11:04:00Z")).toBe("live");
    expect(await confirmLive({ db, assets: assetsServing(pointer.snapshotKey), indexNow }, "2026-11-28T11:09:00Z")).toBe("already-live");
    expect(bodies).toHaveLength(1);
    const sent: unknown = JSON.parse(bodies[0] ?? "null");
    expect(sent).toMatchObject({ host: "bci.jobs", key: INDEXNOW_KEY, keyLocation: `${ORIGIN}/${INDEXNOW_KEY}.txt` });
    expect(JSON.stringify(sent)).toContain(`${ORIGIN}/"`);
    const live = (await listEvents(db, 200)).find((entry) => entry.kind === "snapshot.live");
    expect(live?.detail["seconds"]).toBe(Math.round((Date.parse("2026-11-28T11:04:00Z") - Date.parse(pointer.movedAt)) / 1000));
  });

  test("with no ping configured the snapshot is still noted live", async () => {
    const clean = await openLocalDatabase("serve-live");
    try {
      const store = memoryStore();
      const internet = new Internet();
      internet.serve(listUrl(bamboo), { result: [{ id: "31", jobOpeningName: "Technician", location: { city: "Boston", state: "MA" } }] });
      await collect({ ...context(internet, store, [bamboo]), db: clean.db }, "2026-11-28T11:00:00Z");
      const pointer = await readPointer(clean.db);
      expect(await confirmLive({ db: clean.db, assets: assetsServing(pointer.snapshotKey), indexNow: null }, "2026-11-28T11:03:00Z")).toBe("live");
      expect((await listEvents(clean.db, 50)).some((entry) => entry.kind === "indexnow.pinged")).toBe(false);
    } finally {
      await clean.dispose();
    }
  }, 60000);
});
