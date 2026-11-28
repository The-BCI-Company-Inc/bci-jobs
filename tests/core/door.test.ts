import { describe, expect, test } from "vitest";
import fixtures from "../../fixtures/roles.json";
import { documentJson, removeOrganisationText, UnknownOrganisationError } from "../../src/core/organisation.ts";
import { parseListedRoles, parseRoleDocument, parseRoleFile } from "../../src/core/parse.ts";
import { isOpen, listedRole } from "../../src/core/role.ts";
import { encodeRoleList, robotsText, sitemapXml } from "../../src/core/files.ts";
import { slicesOf } from "../../src/core/slices.ts";
import { organisationFromArguments, removeText } from "../../workshop/text-removal.ts";

const first = fixtures.roles[0];
const withText = { about: "x", organisations: fixtures.organisations };

function withRole(change: Record<string, unknown>): unknown {
  return { ...withText, roles: [{ ...first, ...change }] };
}

describe("outside data is parsed at the door", () => {
  test("the fixtures parse, and say what is drawn", () => {
    const roles = parseRoleFile(fixtures);
    expect(roles).toHaveLength(64);
    expect(fixtures.about).toContain("drawn");
    expect(roles.filter((role) => role.description.length > 0)).toHaveLength(3);
    expect(roles.filter((role) => role.description.length > 0 && !role.drawn)).toHaveLength(0);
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

  test("a description is a list of blocks, and a block of an unknown kind or an empty list is refused", () => {
    expect(() => parseRoleFile(withRole({ description: [{ kind: "html", text: "<b>x</b>" }] }))).toThrow("roles[0].description[0].kind");
    expect(() => parseRoleFile(withRole({ description: [{ kind: "list", items: [] }] }))).toThrow("a list needs at least one item");
    expect(() => parseRoleFile(withRole({ description: [{ kind: "paragraph", text: "" }] }))).toThrow("description[0].text");
    expect(() => parseRoleFile(withRole({ description: "<p>text</p>" }))).toThrow("expected a list");
  });

  test("more blocks than the cap are refused", () => {
    const blocks = Array.from({ length: 401 }, () => ({ kind: "paragraph", text: "x" }));
    expect(() => parseRoleFile(withRole({ description: blocks }))).toThrow("401 blocks");
  });

  test("an employer with no organisation, or a text basis outside the three, is refused", () => {
    expect(() => parseRoleFile({ about: "x", organisations: [], roles: [first] })).toThrow("not in organisations");
    const odd = fixtures.organisations.map((organisation) => ({ ...organisation, textBasis: "everything" }));
    expect(() => parseRoleFile({ about: "x", organisations: odd, roles: [first] })).toThrow("textBasis");
  });

  test("a role with a description under an organisation whose text basis is none is refused", () => {
    const none = fixtures.organisations.map((organisation) => ({ ...organisation, textBasis: "none" }));
    const described = { ...first, description: [{ kind: "paragraph", text: "x" }] };
    expect(() => parseRoleFile({ about: "x", organisations: none, roles: [described] })).toThrow("text basis none");
  });

  test("two roles sharing an address are refused", () => {
    expect(() => parseRoleFile({ ...withText, roles: [first, { ...first, id: "other" }] })).toThrow("share an address");
  });

  test("something that is not a file of roles is refused", () => {
    expect(() => parseRoleFile(null)).toThrow("expected an object");
    expect(() => parseRoleFile({ ...withText, roles: {} })).toThrow("expected a list");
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

describe("removing one organisation's text", () => {
  const document = parseRoleDocument(fixtures);

  test("the data file reads back exactly as it is written, so a removal changes only the text", () => {
    expect(documentJson(document)).toBe(`${JSON.stringify(fixtures, null, 2)}\n`);
  });

  test("the organisation's descriptions go, its text basis becomes none, and others are untouched", () => {
    const removed = removeOrganisationText(document, "neuralink");
    expect(removed.organisations.find((organisation) => organisation.id === "neuralink")?.textBasis).toBe("none");
    expect(removed.organisations.filter((organisation) => organisation.textBasis === "none")).toHaveLength(1);
    expect(removed.roles.filter((role) => role.employer === "Neuralink" && role.description.length > 0)).toHaveLength(0);
    expect(removed.roles.filter((role) => role.description.length > 0)).toHaveLength(2);
    expect(parseRoleDocument(JSON.parse(documentJson(removed))).roles).toHaveLength(64);
  });

  test("an organisation that is not in the data is refused and the known ones are listed", () => {
    expect(() => removeOrganisationText(document, "nobody")).toThrow(UnknownOrganisationError);
    expect(() => removeOrganisationText(document, "nobody")).toThrow("neuralink");
  });
});

describe("the removal command", () => {
  test("removeText returns the whole data file with one organisation's text gone, and refuses an unknown organisation", () => {
    const result: unknown = JSON.parse(removeText(JSON.stringify(fixtures), "merge-labs"));
    expect(parseRoleDocument(result).roles.filter((role) => role.employer === "Merge Labs" && role.description.length > 0)).toHaveLength(0);
    expect(() => removeText(JSON.stringify(fixtures), "nobody")).toThrow("Known organisations");
  });

  test("the organisation comes after --org, with or without the separator pnpm may pass", () => {
    expect(organisationFromArguments(["--", "--org", "neuralink"])).toBe("neuralink");
    expect(organisationFromArguments(["--org", "synchron"])).toBe("synchron");
    expect(organisationFromArguments(["--org"])).toBeUndefined();
    expect(organisationFromArguments([])).toBeUndefined();
    expect(organisationFromArguments(["--org", "--other"])).toBeUndefined();
  });
});

describe("the files crawlers read", () => {
  const roles = parseRoleFile(fixtures);

  test("the sitemap lists open roles with their true change time and never a closed one", () => {
    const xml = sitemapXml(roles);
    expect(xml.match(/<url>/g)).toHaveLength(64 + slicesOf(roles).length);
    expect(xml).toContain("<lastmod>2026-11-26T00:00:00Z</lastmod>");
    expect(xml).not.toContain("research-engineer-neural-decoding");
  });

  test("robots points at the sitemap", () => {
    expect(robotsText()).toContain("Sitemap: https://bci.jobs/sitemap.xml");
  });
});
