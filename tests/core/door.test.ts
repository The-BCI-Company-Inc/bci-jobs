import { describe, expect, test } from "vitest";
import fixtures from "../../fixtures/roles.json";
import { parseListedRoles, parseRoleFile } from "../../src/core/parse.ts";
import { isOpen, listedRole } from "../../src/core/role.ts";
import { encodeRoleList, robotsText, sitemapXml } from "../../src/core/files.ts";

const first = fixtures.roles[0];

function withRole(change: Record<string, unknown>): unknown {
  return { roles: [{ ...first, ...change }] };
}

describe("outside data is parsed at the door", () => {
  test("the fixtures parse, and say what is drawn", () => {
    const roles = parseRoleFile(fixtures);
    expect(roles).toHaveLength(64);
    expect(fixtures.about).toContain("drawn");
    expect(roles.filter((role) => role.description !== null)).toHaveLength(2);
    expect(roles.filter((role) => role.description?.drawn === false)).toHaveLength(0);
    expect(roles.filter((role) => !isOpen(role))).toHaveLength(1);
    expect(roles.filter((role) => role.drawn).length).toBeGreaterThanOrEqual(4);
  });

  test("a role with no title is refused, and the message says where", () => {
    expect(() => parseRoleFile(withRole({ title: "" }))).toThrow("roles[0].title");
  });

  test("a wrong kind of value is refused", () => {
    expect(() => parseRoleFile(withRole({ remote: "yes" }))).toThrow("roles[0].remote");
    expect(() => parseRoleFile(withRole({ places: "Austin" }))).toThrow("roles[0].places");
    expect(() => parseRoleFile(withRole({ listedOn: "Nov 24" }))).toThrow("listedOn");
    expect(() => parseRoleFile(withRole({ confirmedOpenAt: "2026-11-28" }))).toThrow("confirmedOpenAt");
  });

  test("an apply address that is not https is refused", () => {
    expect(() => parseRoleFile(withRole({ applyUrl: "javascript:alert(1)" }))).toThrow("applyUrl");
    expect(() => parseRoleFile(withRole({ applyUrl: "http://example.com/a" }))).toThrow("applyUrl");
  });

  test("a slug that is not an address-safe word list is refused", () => {
    expect(() => parseRoleFile(withRole({ slug: "Has Spaces" }))).toThrow("slug");
  });

  test("two roles sharing an address are refused", () => {
    expect(() => parseRoleFile({ roles: [first, { ...first, id: "other" }] })).toThrow("share an address");
  });

  test("something that is not a file of roles is refused", () => {
    expect(() => parseRoleFile(null)).toThrow("expected an object");
    expect(() => parseRoleFile({ roles: {} })).toThrow("expected a list");
  });

  test("the list the browser loads round-trips and drops everything not needed", () => {
    const roles = parseRoleFile(fixtures);
    const encoded = encodeRoleList(roles);
    const listed = parseListedRoles(JSON.parse(encoded));
    expect(listed).toHaveLength(63);
    expect(encoded).not.toContain("applyUrl");
    expect(encoded).not.toContain("description");
    const newest = roles[0];
    expect(listed[0]).toEqual(newest === undefined ? undefined : listedRole(newest));
  });
});

describe("the files crawlers read", () => {
  const roles = parseRoleFile(fixtures);

  test("the sitemap lists open roles with their true change time and never a closed one", () => {
    const xml = sitemapXml(roles);
    expect(xml.match(/<url>/g)).toHaveLength(64);
    expect(xml).toContain("<lastmod>2026-11-26T00:00:00Z</lastmod>");
    expect(xml).not.toContain("research-engineer-neural-decoding");
  });

  test("robots points at the sitemap", () => {
    expect(robotsText()).toContain("Sitemap: https://bci.jobs/sitemap.xml");
  });
});
