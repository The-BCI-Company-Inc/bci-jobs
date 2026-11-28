import { describe, expect, test } from "vitest";
import labsFile from "../../data/labs.json";
import { admission, positionOf, strictWordCount } from "../../src/core/academic.ts";
import { jobPosting } from "../../src/core/job-posting.ts";
import { roleFacts, roleMeta } from "../../src/core/pages.ts";
import { parseRole } from "../../src/core/parse.ts";
import { parseLabs } from "../../src/core/registry.ts";
import { mentionsNeuro } from "../../src/core/relevance.ts";

const labs = parseLabs(labsFile);

function roleFields(over: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "uni-1",
    slug: "uni-1-postdoc",
    title: "Postdoctoral researcher",
    employer: "Tsinghua University",
    lab: null,
    places: ["Beijing, China"],
    remote: false,
    fn: "Not stated",
    level: "Not stated",
    pay: null,
    modality: "Not stated",
    listedOn: "2026-11-28",
    confirmedOpenAt: "2026-11-28T06:00:00Z",
    updatedAt: "2026-11-28T06:00:00Z",
    closedOn: null,
    foundAt: null,
    applyUrl: "https://example.com/apply/1",
    description: [{ kind: "paragraph", text: "Decoding speech from cortical signals." }],
    drawn: false,
    ...over,
  };
}

describe("the position a title names", () => {
  test.each([
    ["Postdoctoral Researcher in Intracortical Brain-Computer Interfaces", "Postdoc"],
    ["Postdoctoral Research Associate", "Postdoc"],
    ["PhD position: speech neuroprosthesis", "PhD place"],
    ["Doktorand (m/w/d) Neurotechnologie", "PhD place"],
    ["Assistant Professor of Neurosurgery", "Faculty"],
    ["Research Software Engineer, neural decoding", "Research engineer"],
    ["Laboratory Manager", "Staff"],
    ["Junior Specialist-Neuroprosthetics Lab", "Staff"],
    ["Assistant Professional Researcher – Ferguson lab", "Staff"],
    ["Research Associate", "Staff"],
    ["Core Facility Manager", "Facility"],
  ] as const)("%s is %s", (title, position) => {
    expect(positionOf(title)).toBe(position);
  });

  test("a title that names none gives none, rather than a guess", () => {
    expect(positionOf("Opening in the group of Dr Example")).toBeNull();
  });
});

describe("the strict words", () => {
  test("they are counted each time they appear, in every spelling the field uses", () => {
    expect(strictWordCount("Brain-computer interface, brain machine interfaces, BCI, intracortical, ECoG and neuroprosthetics")).toBe(6);
    expect(strictWordCount("computational neuroscience of the visual cortex")).toBe(0);
  });
});

describe("what is admitted", () => {
  test("a role that names a principal investigator at an institution with that lab is admitted by the lab", () => {
    expect(admission(labs, { institution: "Tsinghua University", title: "Postdoctoral researcher", lab: null, text: "Join the group of Professor Xiaorong Gao to work on visual stimulation." })).toBe("lab");
    expect(admission(labs, { institution: "Tsinghua University", title: "Research assistant", lab: "Gao laboratory", text: "" })).toBe("lab");
  });

  test("the same name at an institution that does not have that lab does not admit it", () => {
    expect(admission(labs, { institution: "Institute of Medieval Poetry", title: "Postdoctoral researcher", lab: null, text: "Join the group of Professor Xiaorong Gao to study meter." })).toBe("none");
  });

  test("an institution with admitted labs is not enough: a role that names no lab and no BCI words is not admitted", () => {
    expect(admission(labs, { institution: "Tsinghua University", title: "Postdoc in visual cortex modelling", lab: null, text: "Modelling of receptive fields in primary visual cortex." })).toBe("none");
  });

  test("anywhere else a role needs a strict word in its title, or at least three in its text", () => {
    const elsewhere = { institution: "Institute of Medieval Poetry", lab: null };
    expect(admission(labs, { ...elsewhere, title: "Postdoctoral fellow in brain-computer interfaces", text: "" })).toBe("title");
    expect(admission(labs, { ...elsewhere, title: "Postdoctoral fellow", text: "A BCI for speech. The BCI is intracortical." })).toBe("text");
    expect(admission(labs, { ...elsewhere, title: "Postdoctoral fellow", text: "A BCI for speech. The BCI is trialled in clinic." })).toBe("none");
  });

  test("the keyword rule alone flags a computational neuroscience thread that this rule does not admit", () => {
    const thread = { institution: "University of Nowhere", title: "PhD position in computational neuroscience of vision", lab: null, text: "Neural population models of cortex, EEG and cognition." };
    expect(mentionsNeuro(thread.title, thread.text)).toBe(true);
    expect(admission(labs, thread)).toBe("none");
  });

  test("a surname of two letters never admits a role alone, and an accent does not hide a name", () => {
    expect(admission([{ person: "Li X", institution: "University of Nowhere", country: "", rule: "A", papers: 3, awards: 0, latest: null }], { institution: "University of Nowhere", title: "Postdoc", lab: null, text: "Group of Prof Li" })).toBe("none");
    expect(admission([{ person: "Jose Chavez", institution: "University of Nowhere", country: "", rule: "A", papers: 3, awards: 0, latest: null }], { institution: "University of Nowhere", title: "Postdoc", lab: null, text: "Group of Prof Chávez" })).toBe("lab");
  });
});

describe("an academic role as a record", () => {
  test("it carries a kind, a position and a deadline, and a role without them is a company role", () => {
    const academic = parseRole(roleFields({ kind: "academic", position: "Postdoc", deadline: "2026-12-15" }), "role");
    expect(academic).toMatchObject({ kind: "academic", position: "Postdoc", deadline: "2026-12-15" });
    expect(parseRole(roleFields({}), "role")).toMatchObject({ kind: "company", position: null, deadline: null });
  });

  test("a position that is not one of the six, a position on a company role and a deadline that is not a date are refused", () => {
    expect(() => parseRole(roleFields({ kind: "academic", position: "Gardener" }), "role")).toThrow("position");
    expect(() => parseRole(roleFields({ position: "Postdoc" }), "role")).toThrow("academic");
    expect(() => parseRole(roleFields({ kind: "academic", deadline: "soon" }), "role")).toThrow("deadline");
    expect(() => parseRole(roleFields({ kind: "venture" }), "role")).toThrow("kind");
  });

  test("the role page states the position and the deadline, and the search result gives the deadline as the end of the posting", () => {
    const role = parseRole(roleFields({ kind: "academic", position: "Postdoc", deadline: "2026-12-15" }), "role");
    expect(roleFacts(role).map((fact) => [fact.label, fact.value])).toEqual([["Position", "Postdoc"], ["Apply by", "2026-12-15"]]);
    expect(jobPosting(role)?.validThrough).toBe("2026-12-15");
    expect(jobPosting(parseRole(roleFields({}), "role"))).not.toHaveProperty("validThrough");
  });

  test("a level that repeats the position is stated once, and a title that already names the employer is not followed by it", () => {
    const role = parseRole(roleFields({ kind: "academic", position: "Postdoc", level: "Postdoc", title: "Postdoc in the Gao lab, Tsinghua University" }), "role");
    expect(roleFacts(role).map((fact) => fact.label)).toEqual(["Position"]);
    expect(roleMeta(role).title).toBe("Postdoc in the Gao lab, Tsinghua University | BCI.JOBS");
    expect(roleMeta(parseRole(roleFields({ title: "Postdoctoral researcher" }), "role")).title).toBe("Postdoctoral researcher at Tsinghua University | BCI.JOBS");
  });
});
