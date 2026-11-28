import { describe, expect, test } from "vitest";
import { type CatalogueEntry } from "../../src/core/catalogue.ts";
import { type Role } from "../../src/core/role.ts";
import { vendorOrigin } from "../../worker/adapters/vendor-hosts.ts";
import { type Posting } from "../../worker/adapters/types.ts";
import { MAX_TITLE_CHARACTERS, roleFromPosting, type Sight } from "../../worker/door.ts";

const organisation: CatalogueEntry = { id: "acme", name: "Acme Neuro", country: "United States", segment: "Implants", site: "example.com", admission: "company", kind: "company", window: "full", cadence: "frequent", modality: null, modalitySource: null, vendor: "greenhouse", token: "acme" };
const NOW = "2026-11-28T06:00:00Z";
const SCHEME = "https";
const ELSEWHERE = `${SCHEME}://elsewhere.invalid`;
const PLAIN = `${SCHEME.slice(0, 4)}://example.com`;

function posting(change: Partial<Posting> = {}): Posting {
  return {
    sourceId: "4001",
    title: "Senior Neural Engineer",
    place: "Austin, TX",
    remote: false,
    postedOn: "2026-11-20",
    employer: null,
    deadline: null,
    changeStamp: null,
    applyUrl: `${vendorOrigin("greenhouse", "acme")}/acme/jobs/4001`,
    descriptionHtml: "<p>Build the thing.</p>",
    pay: null,
    ...change,
  };
}

function sight(change: Partial<Sight> = {}): Sight {
  return { organisation, now: NOW, existing: undefined, takenSlugs: new Set(), ...change };
}

describe("a posting becomes a role only through the door", () => {
  test("the role carries the organisation, tags from the title, the posted date, and the text as blocks", () => {
    const role = roleFromPosting(posting(), sight());
    expect(role).toMatchObject({
      id: "acme:greenhouse:4001",
      slug: "acme-senior-neural-engineer",
      employer: "Acme Neuro",
      level: "Senior",
      places: ["Austin, TX"],
      listedOn: "2026-11-20",
      confirmedOpenAt: NOW,
      updatedAt: NOW,
      foundAt: NOW,
      closedOn: null,
      drawn: false,
    });
    expect(role.description).toEqual([{ kind: "paragraph", text: "Build the thing." }]);
  });

  test("an apply address that is not https, is not the vendor's or the organisation's host, or carries a login is refused", () => {
    expect(() => roleFromPosting(posting({ applyUrl: "javascript:alert(1)" }), sight())).toThrow("applyUrl");
    expect(() => roleFromPosting(posting({ applyUrl: `${PLAIN}/a` }), sight())).toThrow("https");
    expect(() => roleFromPosting(posting({ applyUrl: `${ELSEWHERE}/a` }), sight())).toThrow("elsewhere.invalid");
    expect(() => roleFromPosting(posting({ applyUrl: `${SCHEME}://user:pass@example.com/a` }), sight())).toThrow("login");
    expect(roleFromPosting(posting({ applyUrl: `${SCHEME}://example.com/a` }), sight()).applyUrl).toBe(`${SCHEME}://example.com/a`);
  });

  test("a host that merely ends in the vendor's name is not the vendor", () => {
    expect(() => roleFromPosting(posting({ applyUrl: `${SCHEME}://notexample.com/a` }), sight())).toThrow("notexample.com");
  });

  test("pay is plain text and is part of what is shown", () => {
    expect(roleFromPosting(posting({ pay: "<b>$100K</b> &amp; equity" }), sight()).pay).toBe("$100K & equity");
    const first = roleFromPosting(posting({ pay: "$100K" }), sight());
    expect(roleFromPosting(posting({ pay: "$120K" }), sight({ existing: first, now: "2026-11-29T06:00:00Z" })).updatedAt).toBe("2026-11-29T06:00:00Z");
  });

  test("a title is plain text, cut at the cap, and never empty", () => {
    expect(roleFromPosting(posting({ title: "<b>Engineer</b> &amp; Scientist" }), sight()).title).toBe("Engineer & Scientist");
    expect(roleFromPosting(posting({ title: "x".repeat(500) }), sight()).title.length).toBeLessThanOrEqual(MAX_TITLE_CHARACTERS);
    expect(() => roleFromPosting(posting({ title: "<img src=x>" }), sight())).toThrow("title");
  });

  test("an email or a phone number in a place is dropped", () => {
    expect(roleFromPosting(posting({ place: "Austin, TX hr@example.com +1 (512) 555-0100" }), sight()).places).toEqual(["Austin, TX"]);
    expect(roleFromPosting(posting({ place: "" }), sight()).places).toEqual([]);
  });

  test("a vendor id with odd characters is refused", () => {
    expect(() => roleFromPosting(posting({ sourceId: "../etc" }), sight())).toThrow("id");
  });

  test("text goes through the text door: scripts and hidden elements are gone", () => {
    const role = roleFromPosting(posting({ descriptionHtml: "<p>Real</p><script>steal()</script><p style=\"display:none\">hidden</p>" }), sight());
    expect(JSON.stringify(role.description)).not.toContain("steal");
    expect(JSON.stringify(role.description)).not.toContain("hidden");
  });

  test("a posted date that becomes known later replaces the first-seen day, and is never replaced by it", () => {
    const first = roleFromPosting(posting({ postedOn: null }), sight());
    expect(first.listedOn).toBe("2026-11-28");
    const later = roleFromPosting(posting({ postedOn: "2026-09-16" }), sight({ existing: first }));
    expect(later.listedOn).toBe("2026-09-16");
    expect(roleFromPosting(posting({ postedOn: null }), sight({ existing: later })).listedOn).toBe("2026-09-16");
  });

  test("modality comes from the title when it says one, else from the organisation, else it is not stated, and the role says which", () => {
    const withModality = { ...organisation, modality: "EEG", modalitySource: { url: "https://example.com/t", readOn: "2026-11-28" } };
    expect(roleFromPosting(posting({ title: "Intracortical Array Engineer" }), sight({ organisation: withModality }))).toMatchObject({ modality: "Intracortical", modalityBasis: "title" });
    expect(roleFromPosting(posting({ title: "Office Manager" }), sight({ organisation: withModality }))).toMatchObject({ modality: "EEG", modalityBasis: "organisation" });
    expect(roleFromPosting(posting({ title: "Office Manager" }), sight())).toMatchObject({ modality: "Not stated", modalityBasis: "none" });
  });

  test("a future posted date is not trusted: the first-seen day is used", () => {
    expect(roleFromPosting(posting({ postedOn: "2030-01-01" }), sight()).listedOn).toBe("2026-11-28");
    expect(roleFromPosting(posting({ postedOn: null }), sight()).listedOn).toBe("2026-11-28");
  });
});

describe("addresses are kept for life and never collide", () => {
  test("a taken address gets the vendor's id appended", () => {
    const role = roleFromPosting(posting({ sourceId: "4002" }), sight({ takenSlugs: new Set(["acme-senior-neural-engineer"]) }));
    expect(role.slug).toBe("acme-senior-neural-engineer-4002");
  });

  test("a role seen again keeps its address even when its title changes", () => {
    const first = roleFromPosting(posting(), sight());
    const again = roleFromPosting(posting({ title: "Principal Neural Engineer" }), sight({ existing: first, takenSlugs: new Set([first.slug]) }));
    expect(again.slug).toBe(first.slug);
    expect(again.title).toBe("Principal Neural Engineer");
  });
});

describe("what changed is decided by what is shown", () => {
  const first: Role = roleFromPosting(posting(), sight());
  const later = "2026-11-29T06:00:00Z";

  test("the same posting seen later is confirmed open but not changed", () => {
    const again = roleFromPosting(posting(), sight({ now: later, existing: first }));
    expect(again.confirmedOpenAt).toBe(later);
    expect(again.updatedAt).toBe(first.updatedAt);
    expect(again.foundAt).toBe(first.foundAt);
  });

  test("a changed title, place, apply address, remote flag or text moves the change time", () => {
    for (const change of [{ title: "Neural Engineer II" }, { place: "Boston, MA" }, { remote: true }, { descriptionHtml: "<p>New text</p>" }, { applyUrl: `${vendorOrigin("greenhouse", "acme")}/acme/jobs/9` }]) {
      expect(roleFromPosting(posting(change), sight({ now: later, existing: first })).updatedAt).toBe(later);
    }
  });

  test("a list that carries no text keeps the text already held", () => {
    const again = roleFromPosting(posting({ descriptionHtml: null }), sight({ now: later, existing: first }));
    expect(again.description).toEqual(first.description);
    expect(again.updatedAt).toBe(first.updatedAt);
  });

  test("a closed role that is listed again reopens and its change time moves", () => {
    const closed: Role = { ...first, closedOn: "2026-11-27" };
    const reopened = roleFromPosting(posting(), sight({ now: later, existing: closed }));
    expect(reopened.closedOn).toBeNull();
    expect(reopened.updatedAt).toBe(later);
  });
});
