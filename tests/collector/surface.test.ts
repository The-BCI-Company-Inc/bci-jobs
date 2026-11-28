import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type CatalogueEntry } from "../../src/core/catalogue.ts";
import { NOT_STATED, type Role } from "../../src/core/role.ts";
import { DATASET_PATHS, llmsText, licenseText, roleJson, roleMarkdown, roleRecord } from "../../src/core/surface.ts";
import { type Database } from "../../worker/database.ts";
import { DATASET_KEYS, buildDatasets } from "../../worker/datasets.ts";
import { recordEvent } from "../../worker/events.ts";
import { type ObjectStore } from "../../worker/object-store.ts";
import { handleRequest } from "../../worker/serve.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

const SCHEME = "https";
const ORIGIN = `${SCHEME}://bci.jobs`;

function role(over: Partial<Role> = {}): Role {
  return {
    id: "acme:greenhouse:1",
    slug: "acme-engineer",
    title: "Engineer *Senior* [x]",
    employer: "Acme Neuro",
    lab: null,
    places: ["Austin, TX"],
    remote: false,
    fn: "Hardware & engineering",
    level: "Senior",
    pay: "$100K",
    modality: NOT_STATED,
    modalityBasis: "none",
    listedOn: "2026-11-20",
    confirmedOpenAt: "2026-11-28T06:00:00Z",
    updatedAt: "2026-11-25T06:00:00Z",
    closedOn: null,
    foundAt: null,
    applyUrl: "https://example.com/apply/1",
    description: [
      { kind: "heading", text: "About" },
      { kind: "paragraph", text: "We build <b>things</b> with # and _ marks." },
      { kind: "list", items: ["- first", "second | third"] },
    ],
    drawn: false,
    ...over,
  };
}

describe("a role as JSON and as markdown", () => {
  test("the JSON carries the facts, the text blocks and both addresses", () => {
    const record = roleRecord(role());
    expect(record).toMatchObject({ id: "acme:greenhouse:1", url: `${ORIGIN}/role/acme-engineer/`, markdown: `${ORIGIN}/role/acme-engineer.md`, employer: "Acme Neuro", function: "Hardware & engineering", closedOn: null, pay: "$100K" });
    expect(JSON.parse(roleJson(role()))).toEqual(JSON.parse(JSON.stringify(record)));
  });

  test("the markdown twin has the title, the facts, the apply link and the text, with markup characters escaped", () => {
    const text = roleMarkdown(role());
    expect(text.startsWith("# Engineer \\*Senior\\* \\[x\\]\n")).toBe(true);
    expect(text).toContain("- Employer: Acme Neuro");
    expect(text).toContain("[Apply at the employer](https://example.com/apply/1)");
    expect(text).toContain("### About");
    expect(text).toContain("\\<b\\>things\\</b\\> with \\# and \\_ marks");
    expect(text).toContain("- \\- first");
    expect(text).toContain("second \\| third");
    expect(text.endsWith(`Source: ${ORIGIN}/role/acme-engineer/\n`)).toBe(true);
  });

  test("a closed role says so and offers no apply link", () => {
    const text = roleMarkdown(role({ closedOn: "2026-11-27" }));
    expect(text).toContain("- Status: Closed");
    expect(text).not.toContain("Apply at the employer");
  });

  test("a role with no text has no description heading", () => {
    expect(roleMarkdown(role({ description: [] }))).not.toContain("## Description");
  });
});

describe("what an agent is told", () => {
  test("llms.txt names the list, the sitemap, the twins and the open data with its licence", () => {
    const text = llmsText();
    expect(text.startsWith("# BCI.JOBS")).toBe(true);
    for (const path of ["/roles.json", "/sitemap.xml", DATASET_PATHS.roles, DATASET_PATHS.events, DATASET_PATHS.license]) {
      expect(text).toContain(`${ORIGIN}${path}`);
    }
    expect(text).toContain("CC BY 4.0");
  });

  test("the licence text says the employers' words stay theirs", () => {
    expect(licenseText()).toContain("employer's own words");
  });
});

let local: LocalDatabase;
let db: Database;
const catalogue: CatalogueEntry[] = [{ id: "acme", name: "Acme Neuro", country: "United States", segment: "Implants", site: null, admission: "company", kind: "company", modality: null, modalitySource: null, vendor: "greenhouse", token: "acme" }];

function memoryStore(): ObjectStore & { readonly keys: () => string[] } {
  const objects = new Map<string, string>();
  return { put: (key, body) => Promise.resolve(objects.set(key, body)), get: (key) => Promise.resolve(objects.get(key) ?? null), keys: () => [...objects.keys()] };
}

beforeAll(async () => {
  local = await openLocalDatabase("surface");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

describe("the open data, rebuilt nightly", () => {
  const store = memoryStore();
  const assets = { fetch: (): Promise<Response> => Promise.resolve(new Response("asset")) };

  test("before the first build the files are not there, and the licence is", async () => {
    const env = { assets, db, store, mail: null };
    expect((await handleRequest(new Request(`${ORIGIN}${DATASET_PATHS.roles}`), env)).status).toBe(404);
    expect((await handleRequest(new Request(`${ORIGIN}${DATASET_PATHS.license}`), env)).status).toBe(200);
  });

  test("the roles file holds open and recently closed roles, the events file only the public kinds, one line each", async () => {
    const open = role();
    const closed = role({ id: "acme:greenhouse:2", slug: "acme-closed", closedOn: "2026-11-27" });
    for (const value of [open, closed]) {
      await db
        .prepare("INSERT INTO roles (id, organisation_id, slug, listed_on, closed_on, confirmed_open_at, updated_at, record) VALUES (?, 'acme', ?, ?, ?, ?, ?, ?)")
        .bind(value.id, value.slug, value.listedOn, value.closedOn, value.confirmedOpenAt, value.updatedAt, JSON.stringify(value))
        .run();
    }
    await recordEvent(db, { at: "2026-11-20T06:00:00Z", kind: "role.first-seen", roleId: open.id, detail: { organisation: "acme" } });
    await recordEvent(db, { at: "2026-11-21T06:00:00Z", kind: "subscriber.confirmed", roleId: null, detail: { scope: "all" } });
    await recordEvent(db, { at: "2026-11-21T06:01:00Z", kind: "digest.failed", roleId: null, detail: { subscriber: "s1", code: "E" } });
    const run = await buildDatasets(db, store, catalogue, "2026-11-28T03:00:00Z");
    expect(run).toEqual({ roles: 2, events: 1 });
    const lines = ((await store.get(DATASET_KEYS.events)) ?? "").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ kind: "role.first-seen", role: open.id });
    expect(JSON.stringify(lines)).not.toContain("subscriber");
    expect(JSON.parse((await store.get(DATASET_KEYS.roles)) ?? "{}")).toMatchObject({ roles: [{ id: open.id }, { id: closed.id }] });
  });

  test("the files are served open: any site may read them, with the licence named", async () => {
    const env = { assets, db, store, mail: null };
    const response = await handleRequest(new Request(`${ORIGIN}${DATASET_PATHS.events}`), env);
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("x-license")).toBe("CC BY 4.0");
    expect(response.headers.get("link")).toContain('rel="license"');
    expect((await handleRequest(new Request(`${ORIGIN}/data/other.json`), env)).status).toBe(200);
  });
});
