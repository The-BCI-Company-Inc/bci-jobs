import { describe, expect, test } from "vitest";
import { absoluteUrl } from "../../src/core/address.ts";
import posts from "../../fixtures/academic/extract-posts.json";
import { applyEmailOf, contactsOf, deadlineAfter, extractFields, kindOf, placeOf } from "../../src/core/extract.ts";
import { leadRole, readPage } from "../../worker/leads.ts";

const AT = "@";
const LEEDS = `${absoluteUrl("/").replace(/\/$/, "").split("//")[0]}//www.leeds.ac.uk`;

describe("what rules find in the 145 job posts the study read", () => {
  test("every field of every post is what was found when the matches were read, and a field that is not found is missing, not guessed", () => {
    expect(posts).toHaveLength(145);
    for (const post of posts) {
      const found = extractFields(post.title, post.text, post.postedOn);
      expect({ id: post.id, kind: found.kind, deadline: found.deadline, place: found.place, email: found.email === null ? null : "yes" }).toEqual({ id: post.id, ...post.expected });
      expect(found.missing).toEqual((["kind", "deadline", "place", "email"] as const).filter((field) => (field === "email" ? found.email === null : found[field] === null)));
    }
  });

  test("the share found is at least what was read: the kind in 9 of 10 posts, a contact address in 4 of 10, and a closing date or a place only where the post states one", () => {
    const share = (field: "kind" | "deadline" | "place" | "email"): number => posts.filter((post) => post.expected[field] !== null).length / posts.length;
    expect(share("kind")).toBeGreaterThan(0.9);
    expect(share("email")).toBeGreaterThan(0.4);
    expect(share("deadline")).toBeGreaterThan(0.1);
    expect(share("place")).toBeGreaterThan(0.09);
    expect(share("place")).toBeLessThan(0.5);
  });
});

describe("the closing date", () => {
  test("a date with its year is read as it is, a date without a year is the next one after the day of the post, and without that day it is missing", () => {
    expect(deadlineAfter("Application deadline: July 10, 2026.", null)).toBe("2026-07-10");
    expect(deadlineAfter("Please apply by 15 January.", "2026-11-20")).toBe("2027-01-15");
    expect(deadlineAfter("Please apply by 15 January.", "2026-01-02")).toBe("2026-01-15");
    expect(deadlineAfter("Please apply by Dec 1", "2026-12-01")).toBe("2026-12-01");
    expect(deadlineAfter("Please apply by 15 January.", null)).toBeNull();
    expect(deadlineAfter("Review starts in January.", "2026-11-20")).toBeNull();
    expect(deadlineAfter("Apply by 31 February", "2026-11-20")).toBeNull();
  });
});

describe("how to apply by email", () => {
  test("an address is read in the forms a mailing list gives it, once, and not the addresses of a list or a robot", () => {
    const text = `Write to first.last${AT}example.com, or first.last(a)example.com, or person [at] example.org, or alice.smith at example.org, or Bob at example.net. Reply to list-unsubscribe${AT}example.com or noreply${AT}example.com`;
    expect(contactsOf(text).map((contact) => contact.address)).toEqual(["first.last@example.com", "person@example.org", "alice.smith@example.org"]);
  });

  test("the address beside the words about applying is the one to apply to; a lone address is taken, and two with no such words are not guessed between", () => {
    expect(applyEmailOf(`Questions: a.one${AT}example.com. Please send your CV to b.two${AT}example.com by Friday.`)).toBe("b.two@example.com");
    expect(applyEmailOf(`Dr Someone, someone${AT}example.com`)).toBe("someone@example.com");
    expect(applyEmailOf(`Dr One, one${AT}example.com. Dr Two, two${AT}example.com.`)).toBeNull();
    expect(applyEmailOf("no address here")).toBeNull();
  });
});

describe("the place", () => {
  test("a place is taken from a bracketed country, a city and country at the end of the title, a labelled line, or a city and country in brackets, and from nothing else", () => {
    expect(placeOf("Postdoc in Surrey (UK): Research Fellow", "")).toBe("Surrey, UK");
    expect(placeOf("Postdoc position at University of Sussex, Brighton, UK", "")).toBe("Brighton, UK");
    expect(placeOf("Postdoc at the Martinos Center in Boston, MA", "")).toBe("Boston, MA");
    expect(placeOf("Professor of Things (Osnabrück, Germany)", "")).toBe("Osnabrück, Germany");
    expect(placeOf("Postdoc", "Department of X. Location: Pittsburgh, PA Hybrid role. Start date soon.")).toBe("Pittsburgh, PA");
    expect(placeOf("Postdoc in Computational Neuroscience", "We are based in the department of physics and love cities.")).toBeNull();
    expect(placeOf("Postdoc at University of Bern, Switzerland", "")).toBeNull();
    expect(placeOf("Faculty positions at OIST, Japan", "")).toBeNull();
    expect(placeOf("Chair of \"Mind, Brain\", Germany", "")).toBeNull();
  });
});

describe("the kind of position", () => {
  test("the title says it; failing that the sentence that offers the position says it; a word elsewhere in the post does not", () => {
    expect(kindOf("PhD position at Leeds", "")).toBe("PhD place");
    expect(kindOf("Open positions", "Our group is hiring a postdoctoral researcher to work on decoding.")).toBe("Postdoc");
    expect(kindOf("Teaching assistant applications open", "Former students went on to become postdoctoral researchers.")).toBeNull();
    expect(kindOf("Open positions", "")).toBeNull();
  });

  test("a lab page that says 'seeks', puts the sentence far down the page, or writes Ph.D. with its dots still names the kind", () => {
    expect(kindOf("Open positions", "The Quinn Lab seeks a postdoctoral fellow to develop speech decoding.")).toBe("Postdoc");
    expect(kindOf("Open positions", `${"About the lab and its people. ".repeat(80)}The lab is currently seeking a full-time postdoc for a trial.`)).toBe("Postdoc");
    expect(kindOf("Join the lab", "We're looking for a Ph.D. student to work on somatosensory neuroprosthetics.")).toBe("PhD place");
  });
});

describe("a page read for a lead gives the role its place, its kind and its closing date, and says which of them it could not find", () => {
  const html = (body: string): string => `<html><head><title>Join the lab</title></head><body><p>${body}</p></body></html>`;

  test("what the page states reaches the role, and what it does not state is named as missing", () => {
    const stated = readPage(html("Location: Pittsburgh, PA. We are recruiting a postdoctoral researcher for brain-computer interface work. Apply by 5 March 2027."), `${LEEDS}/jobs/1`, { lab: null, institution: "University of Leeds" }, null);
    expect(stated).toMatchObject({ place: "Pittsburgh, PA", deadline: "2027-03-05", kind: "Postdoc", missing: [] });
    const bare = readPage(html("A page about brain-computer interface work."), `${LEEDS}/jobs/2`, { lab: "Quinn Lab", institution: "University of Leeds" }, null);
    expect(bare).toMatchObject({ place: null, deadline: null, kind: null, missing: ["kind", "deadline", "place"] });
    const role = stated === null ? null : leadRole({ id: "x:1", title: "t", postedOn: null, link: `${LEEDS}/jobs/1` }, stated, "slug", "2026-12-01T06:00:00Z");
    expect(role).toMatchObject({ position: "Postdoc", deadline: "2027-03-05", places: ["Pittsburgh, PA"] });
  });

  test("a year-less date on a page is counted from the day of the post that led to it", () => {
    const page = readPage(html("We are recruiting a postdoctoral researcher for brain-computer interface work. Apply by 5 March."), `${LEEDS}/jobs/3`, { lab: null, institution: "University of Leeds" }, "2026-12-01");
    expect(page?.deadline).toBe("2027-03-05");
  });
});
