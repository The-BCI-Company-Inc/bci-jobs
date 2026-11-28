import { describe, expect, test } from "vitest";
import { tagTitle } from "../../src/core/tags.ts";

describe("tags come from a title by conservative rules", () => {
  const cases: readonly (readonly [string, string, string, string])[] = [
    ["Senior Software Engineer - Generalist", "Software, data & ML", "Senior", "Not stated"],
    ["Mechanical Engineering Manager - Advanced Medical Devices", "Hardware & engineering", "Lead", "Not stated"],
    ["Postdoctoral Researcher, Intracortical Speech Decoding", "Research & science", "Postdoc", "Intracortical"],
    ["Electrical Test Engineer Intern", "Hardware & engineering", "Intern", "Not stated"],
    ["PhD Position, Non-invasive Motor Decoding", "Research & science", "PhD", "Not stated"],
    ["Senior Data Scientist", "Software, data & ML", "Senior", "Not stated"],
    ["Field Clinical Specialist", "Operations & business", "Not stated", "Not stated"],
    ["Field Clinical Specialist PT Los Angeles, CA (Client Success)", "Operations & business", "Not stated", "Not stated"],
    ["Clinical Account Manager- Long Island/Queens", "Operations & business", "Not stated", "Not stated"],
    ["Clinical Specialist - Philadelphia, PA", "Operations & business", "Not stated", "Not stated"],
    ["Field Clinical Engineer", "Operations & business", "Not stated", "Not stated"],
    ["Clinical Account Specialist - Midwest", "Operations & business", "Not stated", "Not stated"],
    ["Clinical Trial Manager", "Clinical, regulatory & quality", "Not stated", "Not stated"],
    ["Manager Clinical Affairs", "Clinical, regulatory & quality", "Not stated", "Not stated"],
    ["Sr. Supplier Quality Engineer", "Clinical, regulatory & quality", "Senior", "Not stated"],
    ["Associate General Counsel, Product", "Operations & business", "Not stated", "Not stated"],
    ["Territory Manager - Seattle", "Operations & business", "Not stated", "Not stated"],
    ["Senior Project Manager - SCI/CI", "Operations & business", "Senior", "Not stated"],
    ["EEG Research Associate", "Research & science", "Not stated", "EEG"],
    ["Endovascular Device Engineer", "Not stated", "Not stated", "Endovascular"],
    ["Analog and Mixed-Signal IC Design Engineer Intern", "Hardware & engineering", "Intern", "Not stated"],
    ["Analog Circuit Engineer", "Hardware & engineering", "Not stated", "Not stated"],
    ["Robot Optics Intern", "Hardware & engineering", "Intern", "Not stated"],
    ["Design Assurance Engineer", "Clinical, regulatory & quality", "Not stated", "Not stated"],
    ["Senior Android Developer", "Software, data & ML", "Senior", "Not stated"],
    ["IT Security & Identity Engineer", "Software, data & ML", "Not stated", "Not stated"],
    ["Associate Therapy Consultant - Chicago", "Operations & business", "Not stated", "Not stated"],
  ];

  test.each(cases)("%s", (title, fn, level, modality) => {
    expect(tagTitle(title)).toEqual({ fn, level, modality });
  });

  test("a title that fits two functions, or none, stays unknown and is never guessed", () => {
    expect(tagTitle("Clinical Software Engineer").fn).toBe("Not stated");
    expect(tagTitle("Veterinary Technician").fn).toBe("Not stated");
    expect(tagTitle("Engineer").fn).toBe("Not stated");
    expect(tagTitle("Clinical Software Manager").fn).toBe("Not stated");
    expect(tagTitle("Software Product Manager").fn).toBe("Software, data & ML");
  });

  test("a title naming two modalities states none", () => {
    expect(tagTitle("EEG and ECoG Scientist").modality).toBe("Not stated");
  });

  test("lead as a verb or a noun is not a level, and a principal investigator is not senior", () => {
    expect(tagTitle("Manufacturing Technician - Lead Assembly").level).toBe("Not stated");
    expect(tagTitle("Principal Investigator").level).toBe("Not stated");
  });

  test("a project manager is a role, not a level", () => {
    expect(tagTitle("Project Manager").level).toBe("Not stated");
  });
});
