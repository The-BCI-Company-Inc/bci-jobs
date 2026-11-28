import { describe, expect, test } from "vitest";
import { parseDescription } from "../../src/core/describe.ts";
import { formatInstant, formatLongDate, formatShortDate, daysBetween } from "../../src/core/dates.ts";
import { mailPanelHtml, isEmailAddress } from "../../src/core/mail.ts";
import { escapeHtml, pagerHtml, rowHtml } from "../../src/core/markup.ts";
import { placeText } from "../../src/core/places.ts";
import { queryFromState, stateFromQuery } from "../../src/core/query.ts";
import { EMPTY_STATE } from "../../src/core/filter.ts";
import { type ListedRole } from "../../src/core/role.ts";
import { slugify } from "../../src/core/address.ts";

const role: ListedRole = {
  id: "x1",
  slug: "acme-engineer",
  title: "Engineer <script>alert(1)</script>",
  employer: 'Acme "Labs" & Co',
  lab: null,
  places: ["Austin, TX", "Fremont, CA"],
  remote: false,
  fn: "Hardware & engineering",
  level: "Not stated",
  modality: "EEG",
  listedOn: "2026-11-24",
};

describe("a visitor's and an employer's words never become markup", () => {
  test("a row escapes the title, the employer and the address", () => {
    const html = rowHtml(role, false, '?q="><script>');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Acme &quot;Labs&quot; &amp; Co");
    expect(html).toContain('href="/role/acme-engineer/?q=&quot;&gt;&lt;script&gt;"');
  });

  test("escaping covers every character that can open a tag or an attribute", () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&`)).toBe("&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;");
  });

  test("a description with markup stays text in a block", () => {
    const blocks = parseDescription("## <b>Bold</b>\n<img src=x onerror=alert(1)>\n\n- <script>x</script>\n- two");
    expect(blocks).toEqual([
      { kind: "heading", text: "<b>Bold</b>" },
      { kind: "paragraph", text: "<img src=x onerror=alert(1)>" },
      { kind: "list", items: ["<script>x</script>", "two"] },
    ]);
  });

  test("control characters in a description are dropped", () => {
    expect(parseDescription("a\u0000b\u001bc")).toEqual([{ kind: "paragraph", text: "abc" }]);
  });

  test("the email panel escapes the address typed into it", () => {
    const html = mailPanelHtml({ phase: "sent", scope: "all", email: '"><script>', hasSearch: false, searchSummary: "", searchTotal: 0 });
    expect(html).not.toContain("<script>");
  });
});

describe("what a row and a pager say", () => {
  test("places read as the board draws them", () => {
    expect(placeText({ ...role, places: [] })).toBe("Not stated");
    expect(placeText({ ...role, places: [], remote: true })).toBe("Remote");
    expect(placeText({ ...role, places: ["Austin, TX"], remote: true })).toBe("Austin, TX · remote");
    expect(placeText(role)).toBe("Austin, TX +1");
    expect(placeText({ ...role, places: ["a", "b", "c", "d", "e"] })).toBe("5 locations");
  });

  test("dates are written as dates, never as days ago", () => {
    expect(formatShortDate("2026-11-24")).toBe("Nov 24");
    expect(formatLongDate("2026-11-24")).toBe("Nov 24, 2026");
    expect(formatInstant("2026-11-28T06:02:00Z")).toBe("Nov 28, 6:02 am UTC");
    expect(formatInstant("2026-11-28T00:05:00Z")).toBe("Nov 28, 12:05 am UTC");
    expect(formatInstant("2026-11-28T15:30:00Z")).toBe("Nov 28, 3:30 pm UTC");
    expect(daysBetween("2026-11-21", "2026-11-28")).toBe(7);
  });

  test("a short list has no pager; a long one names its range and its pages", () => {
    expect(pagerHtml(25, 1)).toBe("");
    const html = pagerHtml(63, 2);
    expect(html).toContain("26–50 of 63");
    expect(html).toContain('data-page="3"');
    expect(html).toContain("Page 2 of 3");
  });

  test("the address keeps the search, the choices in the order made, the sort and the page", () => {
    const state = { query: "neural link", sort: "old" as const, page: 2, choices: [{ facet: "place" as const, key: "c:United States" }, { facet: "mod" as const, key: "Ultrasound & molecular" }] };
    const query = queryFromState(state);
    expect(stateFromQuery(query)).toEqual(state);
    expect(queryFromState(EMPTY_STATE)).toBe("");
  });

  test("a hand-made address is read as far as it makes sense", () => {
    expect(stateFromQuery("?q=a+b&f=nonsense:x&f=mod:EEG&f=mod:EEG&page=0&sort=zzz")).toEqual({ query: "a b", sort: "new", page: 1, choices: [{ facet: "mod", key: "EEG" }] });
  });

  test("an email address needs an at sign and a dot", () => {
    expect(isEmailAddress("a@example.com")).toBe(true);
    expect(isEmailAddress("a@example")).toBe(false);
    expect(isEmailAddress("a b@example.com")).toBe(false);
  });

  test("addresses are plain lower-case words", () => {
    expect(slugify("ETH Zürich: Research & Co.")).toBe("eth-zurich-research-co");
  });
});
