import { describe, expect, test } from "vitest";
import catalogueFile from "../../data/organisations.json";
import { parseCatalogue, parseDocumentedApis } from "../../src/core/catalogue.ts";

const entry = { id: "acme", name: "Acme", country: "USA", segment: "invasive BCI", vendor: "greenhouse", token: "acme" };

function file(...entries: unknown[]): unknown {
  return { organisations: entries };
}

describe("the organisation table says who is read", () => {
  const entries = parseCatalogue(catalogueFile);

  test("the seeded table parses, with only vendors a program reads and no board twice", () => {
    expect(entries).toHaveLength(26);
    expect(new Set(entries.map((organisation) => organisation.vendor))).toEqual(new Set(["greenhouse", "lever", "personio", "bamboohr", "breezy", "ashby"]));
    expect(new Set(entries.map((organisation) => `${organisation.vendor}/${organisation.token}`)).size).toBe(26);
  });

  test("a parent organisation's board and a repeated token are left out", () => {
    const ids = entries.map((organisation) => organisation.id);
    expect(ids).not.toContain("arbor-neurotech");
    expect(ids).not.toContain("artinis");
    expect(ids).toContain("neuralink");
    expect(ids).not.toContain("muse");
    expect(ids).not.toContain("myndlift");
  });

  test("a vendor with no documented public API and a robots file that refuses us is not a vendor here", () => {
    expect(() => parseCatalogue(file({ ...entry, vendor: "recruitee" }))).toThrow("vendor");
  });

  test("a token that could name another address is refused", () => {
    expect(() => parseCatalogue(file({ ...entry, token: "../admin" }))).toThrow("token");
    expect(() => parseCatalogue(file({ ...entry, token: "a b" }))).toThrow("token");
  });

  test("an organisation's own site is a bare domain, or none", () => {
    expect(parseCatalogue(file({ ...entry, site: "example.com" }))[0]?.site).toBe("example.com");
    expect(parseCatalogue(file(entry))[0]?.site).toBeNull();
    expect(() => parseCatalogue(file({ ...entry, site: "https://example.com/jobs" }))).toThrow("site");
    expect(() => parseCatalogue(file({ ...entry, site: "Example.COM" }))).toThrow("site");
    expect(entries.filter((organisation) => organisation.site !== null).length).toBeGreaterThanOrEqual(10);
  });

  test("an organisation is admitted whole by default, or by neuro keywords, and is a company unless it says academic", () => {
    const [plain] = parseCatalogue(file(entry));
    expect(plain).toMatchObject({ admission: "company", kind: "company" });
    const [keyword] = parseCatalogue(file({ ...entry, admission: "keyword", kind: "academic" }));
    expect(keyword).toMatchObject({ admission: "keyword", kind: "academic" });
    expect(() => parseCatalogue(file({ ...entry, admission: "everything" }))).toThrow("admission");
    expect(() => parseCatalogue(file({ ...entry, kind: "club" }))).toThrow("kind");
  });

  test("an organisation may name its modality, and only one the facet knows", () => {
    expect(parseCatalogue(file(entry))[0]?.modality).toBeNull();
    expect(parseCatalogue(file({ ...entry, modality: "EEG" }))[0]?.modality).toBe("EEG");
    expect(() => parseCatalogue(file({ ...entry, modality: "Telepathy" }))).toThrow("modality");
  });

  test("vendors read through a documented public API are named in the table, and only vendors we know", () => {
    expect(parseDocumentedApis(catalogueFile)).toEqual(["ashby"]);
    expect(parseDocumentedApis({ organisations: [] })).toEqual([]);
    expect(() => parseDocumentedApis({ documentedApis: { nothing: "x" } })).toThrow("expected one of");
  });

  test("a repeated id or a board two organisations share is refused", () => {
    expect(() => parseCatalogue(file(entry, { ...entry, token: "other" }))).toThrow("id appears twice");
    expect(() => parseCatalogue(file(entry, { ...entry, id: "acme-two", token: "ACME" }))).toThrow("already another organisation's");
  });
});
