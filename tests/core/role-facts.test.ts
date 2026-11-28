import { describe, expect, it } from "vitest";
import { describedRows } from "../../src/core/describe.ts";
import { roleFacts } from "../../src/core/pages.ts";
import { NOT_STATED, type Block, type Role } from "../../src/core/role.ts";

function role(changes: Partial<Role>): Role {
  return {
    id: "a",
    slug: "a",
    title: "Role",
    employer: "Acme",
    lab: null,
    places: ["Austin, TX"],
    remote: false,
    fn: "Hardware & engineering",
    level: "Senior",
    pay: "$90,000 a year",
    modality: "EEG",
    modalityBasis: "title",
    listedOn: "2026-11-20",
    confirmedOpenAt: "2026-11-28T06:02:00Z",
    updatedAt: "2026-11-20T00:00:00Z",
    closedOn: null,
    foundAt: null,
    applyUrl: "https://example.com/jobs/x",
    description: [],
    drawn: false,
    kind: "company",
    position: null,
    deadline: null,
    ...changes,
  };
}

describe("the strip under the title", () => {
  it("holds level, pay and function in that order", () => {
    expect(roleFacts(role({})).map((fact) => fact.label)).toEqual(["Level", "Pay", "Function"]);
  });

  it("leaves out a level that is not stated", () => {
    expect(roleFacts(role({ level: NOT_STATED })).map((fact) => fact.label)).toEqual(["Pay", "Function"]);
  });

  it("shows pay only when the posting states one", () => {
    expect(roleFacts(role({ pay: null })).map((fact) => fact.label)).toEqual(["Level", "Function"]);
  });

  it("leaves out a function that is not stated, and is empty when nothing is known", () => {
    expect(roleFacts(role({ level: NOT_STATED, pay: null, fn: NOT_STATED }))).toEqual([]);
  });
});

const heading = (text: string): Block => ({ kind: "heading", text });
const paragraph = (text: string): Block => ({ kind: "paragraph", text });
const list = (...items: string[]): Block => ({ kind: "list", items });

describe("description rows", () => {
  it("is null when the employer sent no headings, so the text stays one plain block", () => {
    expect(describedRows([paragraph("One paragraph."), list("and a list")])).toBeNull();
  });

  it("gives each heading a row with the text that follows it", () => {
    const rows = describedRows([heading("About"), paragraph("First."), heading("Duties"), list("One", "Two")]);
    expect(rows?.map((row) => row.heading)).toEqual(["About", "Duties"]);
    expect(rows?.[1]?.body).toEqual([{ kind: "list", items: ["One", "Two"] }]);
  });

  it("keeps text that comes before the first heading as a row with no heading", () => {
    const rows = describedRows([paragraph("Opening words."), heading("Duties"), paragraph("Do things.")]);
    expect(rows?.map((row) => row.heading)).toEqual([null, "Duties"]);
    expect(rows?.[0]?.body).toEqual([{ kind: "paragraph", text: "Opening words." }]);
  });

  it("keeps a heading that has no text under it", () => {
    expect(describedRows([heading("Alone")])).toEqual([{ heading: "Alone", body: [] }]);
  });
});
