import { describe, expect, test } from "vitest";
import { descriptionHtml, jobPosting, jobPostingJson } from "../../src/core/job-posting.ts";
import { NOT_STATED, type Role } from "../../src/core/role.ts";

function role(over: Partial<Role>): Role {
  return {
    id: "acme:1",
    slug: "neural-engineer-acme",
    title: "Neural Engineer (Firmware)",
    employer: "Acme Neuro",
    lab: null,
    places: ["Austin, TX"],
    remote: false,
    fn: "Hardware & engineering",
    level: NOT_STATED,
    pay: "$150,000 - $180,000",
    modality: "EEG",
    modalityBasis: "title",
    listedOn: "2026-11-20",
    confirmedOpenAt: "2026-11-28T06:02:00Z",
    updatedAt: "2026-11-20T00:00:00Z",
    closedOn: null,
    foundAt: null,
    applyUrl: "https://example.com/jobs/x",
    description: [
      { kind: "heading", text: "About the role" },
      { kind: "paragraph", text: "We build <b>firmware</b> & more." },
      { kind: "list", items: ["Python", "C++"] },
    ],
    drawn: false,
    kind: "company",
    position: null,
    deadline: null,
    ...over,
  };
}

describe("job markup says only what the page says", () => {
  test("an open role with a known country carries its title, text, real date, organisation, place and no pay or expiry", () => {
    const posting = jobPosting(role({}));
    expect(posting).toEqual({
      "@context": "https://schema.org",
      "@type": "JobPosting",
      title: "Neural Engineer (Firmware)",
      description: "<h3>About the role</h3><p>We build &lt;b&gt;firmware&lt;/b&gt; &amp; more.</p><ul><li>Python</li><li>C++</li></ul>",
      datePosted: "2026-11-20",
      hiringOrganization: { "@type": "Organization", name: "Acme Neuro" },
      directApply: false,
      jobLocation: [{ "@type": "Place", address: { "@type": "PostalAddress", addressLocality: "Austin", addressRegion: "TX", addressCountry: "US" } }],
    });
    expect(JSON.stringify(posting)).not.toContain("baseSalary");
    expect(JSON.stringify(posting)).not.toContain("150,000");
    expect(JSON.stringify(posting)).not.toContain("validThrough");
  });

  test("the text of the markup is the text of the page: every block, escaped, in order", () => {
    const blocks = role({}).description;
    const text = descriptionHtml(blocks).replace(/<[^>]*>/g, "|").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").split("|").filter((piece) => piece !== "");
    expect(text).toEqual(["About the role", "We build <b>firmware</b> & more.", "Python", "C++"]);
  });

  test("a role whose country is not known gets no markup, and neither does one with a place the program cannot read", () => {
    expect(jobPosting(role({ places: ["Midwest"] }))).toBeNull();
    expect(jobPosting(role({ places: ["Austin, TX", "Central, IL, WI, MI, IN"] }))).toBeNull();
    expect(jobPosting(role({ places: [] }))).toBeNull();
    expect(jobPosting(role({ places: ["REMOTE"], remote: true }))).toBeNull();
  });

  test("a remote role names the countries it may be done from and is marked as remote", () => {
    const posting = jobPosting(role({ places: ["United States - Remote"], remote: true }));
    expect(posting?.jobLocationType).toBe("TELECOMMUTE");
    expect(posting?.applicantLocationRequirements).toEqual([{ "@type": "Country", name: "US" }]);
    expect(posting?.jobLocation).toBeUndefined();
  });

  test("a hybrid role is a place, not a remote role", () => {
    const posting = jobPosting(role({ places: ["Cambridge, MA - Hybrid"], remote: true }));
    expect(posting?.jobLocationType).toBeUndefined();
    expect(posting?.jobLocation).toHaveLength(1);
  });

  test("a closed role, a drawn role and a role with no text get no markup", () => {
    expect(jobPosting(role({ closedOn: "2026-11-24" }))).toBeNull();
    expect(jobPosting(role({ drawn: true }))).toBeNull();
    expect(jobPosting(role({ description: [] }))).toBeNull();
  });

  test("an employer's text cannot close the script tag or open another", () => {
    const hostile = role({ title: "</script><img src=x onerror=alert(1)>", description: [{ kind: "paragraph", text: "</script><script>alert(1)</script>" }] });
    const json = jobPostingJson(hostile) ?? "";
    expect(json).not.toContain("<");
    expect(json).not.toContain(">");
    expect(JSON.parse(json)).toMatchObject({ title: "</script><img src=x onerror=alert(1)>" });
  });
});
