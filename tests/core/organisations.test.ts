import { describe, expect, test } from "vitest";
import catalogueFile from "../../data/organisations.json";
import { parseCatalogue } from "../../src/core/catalogue.ts";

const entry = { id: "acme", name: "Acme", country: "USA", segment: "invasive BCI", vendor: "greenhouse", token: "acme" };

function file(...entries: unknown[]): unknown {
  return { organisations: entries };
}

describe("the organisation table says who is read", () => {
  const entries = parseCatalogue(catalogueFile);

  test("the seeded table parses, with only vendors a program reads and no board twice", () => {
    expect(entries).toHaveLength(18);
    expect(new Set(entries.map((organisation) => organisation.vendor))).toEqual(new Set(["greenhouse", "lever", "personio", "bamboohr", "workable", "breezy"]));
    expect(new Set(entries.map((organisation) => `${organisation.vendor}/${organisation.token}`)).size).toBe(18);
  });

  test("a parent organisation's board and a repeated token are left out", () => {
    const ids = entries.map((organisation) => organisation.id);
    expect(ids).not.toContain("arbor-neurotech");
    expect(ids).not.toContain("artinis");
    expect(ids).toContain("neuralink");
    expect(ids).not.toContain("muse");
  });

  test("a vendor whose robots file refuses us is not a vendor here", () => {
    expect(() => parseCatalogue(file({ ...entry, vendor: "ashby" }))).toThrow("vendor");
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

  test("a repeated id or a board two organisations share is refused", () => {
    expect(() => parseCatalogue(file(entry, { ...entry, token: "other" }))).toThrow("id appears twice");
    expect(() => parseCatalogue(file(entry, { ...entry, id: "acme-two", token: "ACME" }))).toThrow("already another organisation's");
  });
});
