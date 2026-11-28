import { describe, expect, test } from "vitest";
import { adapterFor } from "../../worker/adapters/index.ts";
import { vendorOrigin } from "../../worker/adapters/vendor-hosts.ts";
import { type Adapter } from "../../worker/adapters/types.ts";
import { VENDORS, type Vendor } from "../../src/core/catalogue.ts";

function adapter(vendor: Vendor): Adapter {
  const found = adapterFor(vendor);
  if (found === undefined) {
    throw new Error(`no adapter for ${vendor}`);
  }
  return found;
}

function tokenFor(vendor: Vendor): string {
  return vendor === "jsonld" ? "jobs-ac-uk" : vendor === "ucrecruit" ? "ucsf" : vendor === "workday" ? "cmu" : "acme";
}

describe("every vendor in the table that we read has an adapter that builds its own list address", () => {
  test("the read vendors", () => {
    for (const vendor of VENDORS.filter((name) => name !== "smartrecruiters")) {
      expect(adapter(vendor).listUrl(tokenFor(vendor)).startsWith(vendorOrigin(vendor, tokenFor(vendor)))).toBe(true);
    }
  });

  test("a campus or a board that is not in the list of those read has no address", () => {
    expect(() => adapter("ucrecruit").listUrl("elsewhere")).toThrow("campus");
    expect(() => adapter("jsonld").listUrl("elsewhere")).toThrow("board");
    expect(() => adapter("workday").listUrl("elsewhere")).toThrow("tenant");
  });
});

describe("Greenhouse", () => {
  const body = JSON.stringify({
    jobs: [
      { id: 4001, title: "Neural Engineer", location: { name: "Austin, TX" }, first_published: "2026-11-20T10:00:00-05:00", updated_at: "2026-11-25T09:00:00-05:00", absolute_url: `${vendorOrigin("greenhouse", "acme")}/acme/jobs/4001` },
      { id: 4002, title: "Operations Lead", location: null, absolute_url: `${vendorOrigin("greenhouse", "acme")}/acme/jobs/4002` },
    ],
  });

  test("a list becomes postings, a missing location is an empty place, and the change stamp is kept for the detail rule", () => {
    const postings = adapter("greenhouse").parseList(body, "acme");
    expect(postings).toHaveLength(2);
    expect(postings[0]).toMatchObject({ sourceId: "4001", title: "Neural Engineer", place: "Austin, TX", remote: false, postedOn: "2026-11-20", changeStamp: "2026-11-25T09:00:00-05:00", descriptionHtml: null });
    expect(postings[1]).toMatchObject({ place: "", postedOn: null });
  });

  test("the detail address names the board and the job, and the content is the description", () => {
    const [first] = adapter("greenhouse").parseList(body, "acme");
    expect(first === undefined ? null : adapter("greenhouse").detailUrl("acme", first)).toContain("/v1/boards/acme/jobs/4001");
    expect(adapter("greenhouse").parseDetail(JSON.stringify({ content: "&lt;p&gt;Hello&lt;/p&gt;" }))?.descriptionHtml).toBe("&lt;p&gt;Hello&lt;/p&gt;");
  });

  test("a body that is not the vendor's shape is refused at the door, saying where", () => {
    expect(() => adapter("greenhouse").parseList("<html>", "acme")).toThrow("not JSON");
    expect(() => adapter("greenhouse").parseList(JSON.stringify({ jobs: [{ id: 1 }] }), "acme")).toThrow("greenhouse list.jobs[0].title");
    expect(() => adapter("greenhouse").parseList(JSON.stringify({ nothing: [] }), "acme")).toThrow("expected a list");
  });
});

describe("Lever", () => {
  const body = JSON.stringify([
    {
      id: "abc-1",
      text: "Firmware Engineer",
      categories: { location: "Toronto, Canada" },
      workplaceType: "remote",
      createdAt: 1_764_000_000_000,
      hostedUrl: `${vendorOrigin("lever", "acme").replace("api.", "jobs.")}/acme/abc-1`,
      description: "<div>We build.</div>",
      lists: [{ text: "You will", content: "<li>Write code</li>" }],
      additional: "<div>Apply today.</div>",
    },
  ]);

  test("remote comes from the workplace type and the description is assembled from its parts in order", () => {
    const [posting] = adapter("lever").parseList(body, "acme");
    expect(posting).toMatchObject({ sourceId: "abc-1", title: "Firmware Engineer", place: "Toronto, Canada", remote: true });
    const html = posting?.descriptionHtml ?? "";
    expect(html.indexOf("We build.")).toBeLessThan(html.indexOf("You will"));
    expect(html.indexOf("You will")).toBeLessThan(html.indexOf("Write code"));
    expect(html.indexOf("Write code")).toBeLessThan(html.indexOf("Apply today."));
  });

  test("a list heading is escaped, not trusted", () => {
    const hostile = JSON.stringify([{ id: "x", text: "T", hostedUrl: "https://example.com/x", lists: [{ text: "<script>x</script>", content: "<li>a</li>" }] }]);
    const [posting] = adapter("lever").parseList(hostile, "acme");
    expect(posting?.descriptionHtml).not.toContain("<script>");
  });
});

describe("Personio", () => {
  const body = `<?xml version="1.0" encoding="UTF-8"?><workzag-jobs>
<position><id>77</id><office>Berlin</office><name><![CDATA[Signal Processing Engineer]]></name><createdAt>2026-11-10T08:00:00+00:00</createdAt>
<jobDescriptions><jobDescription><name>Tasks</name><value><![CDATA[<p>Process signals.</p>]]></value></jobDescription></jobDescriptions></position>
<position><id>78</id><office>Munich</office><name>Sales &amp; Support</name></position></workzag-jobs>`;

  test("positions become postings with the description sections joined under their names", () => {
    const postings = adapter("personio").parseList(body, "acme");
    expect(postings).toHaveLength(2);
    expect(postings[0]).toMatchObject({ sourceId: "77", title: "Signal Processing Engineer", place: "Berlin", postedOn: "2026-11-10" });
    expect(postings[0]?.descriptionHtml).toContain("Process signals.");
    expect(postings[0]?.descriptionHtml).toContain("Tasks");
    expect(postings[0]?.applyUrl).toBe(`${vendorOrigin("personio", "acme")}/job/77`);
    expect(postings[1]?.title).toBe("Sales & Support");
  });

  test("a page that is not a Personio feed is refused, and a position without a name is refused", () => {
    expect(() => adapter("personio").parseList("<html>login</html>", "acme")).toThrow("not a Personio job feed");
    expect(() => adapter("personio").parseList("<workzag-jobs><position><id>1</id></position></workzag-jobs>", "acme")).toThrow("an id and a name");
  });
});

describe("Ashby", () => {
  const board = vendorOrigin("ashby", "acme").replace("api.", "jobs.");
  const body = JSON.stringify({
    jobs: [
      { id: "u-1", title: "Research Associate", location: "Brisbane, CA", isListed: true, isRemote: false, publishedAt: "2026-08-11T22:11:06.269+00:00", applyUrl: `${board}/acme/u-1/application`, jobUrl: `${board}/acme/u-1`, descriptionHtml: "<p>Do research.</p>", compensation: { compensationTierSummary: "$100K - $135K" } },
      { id: "u-2", title: "Hidden Role", location: "Remote", isListed: false, applyUrl: `${board}/acme/u-2`, descriptionHtml: "<p>x</p>" },
      { id: "u-3", title: "No Pay", location: "Austin, TX", isListed: true, isRemote: true, jobUrl: `${board}/acme/u-3`, descriptionHtml: null },
    ],
  });

  test("listed jobs become postings with their text and pay, and an unlisted job is skipped", () => {
    const postings = adapter("ashby").parseList(body, "acme");
    expect(postings.map((posting) => posting.sourceId)).toEqual(["u-1", "u-3"]);
    expect(postings[0]).toMatchObject({ place: "Brisbane, CA", postedOn: "2026-08-11", pay: "$100K - $135K", descriptionHtml: "<p>Do research.</p>" });
    expect(postings[1]).toMatchObject({ remote: true, pay: null, applyUrl: `${board}/acme/u-3` });
  });

  test("the address asks for compensation and names the board", () => {
    expect(adapter("ashby").listUrl("acme")).toBe(`${vendorOrigin("ashby", "acme")}/posting-api/job-board/acme?includeCompensation=true`);
  });
});

describe("BambooHR, Workable and Breezy", () => {
  test("BambooHR builds the apply address from the board and the id", () => {
    const [posting] = adapter("bamboohr").parseList(JSON.stringify({ result: [{ id: "12", jobOpeningName: "Technician", location: { city: "Boston", state: "MA" }, isRemote: false }] }), "acme");
    expect(posting).toMatchObject({ sourceId: "12", title: "Technician", place: "Boston, MA", remote: false, descriptionHtml: null });
    expect(posting?.applyUrl).toBe(`${vendorOrigin("bamboohr", "acme")}/careers/12`);
  });

  test("BambooHR's text, posting date and pay come from the opening's own page", () => {
    const [posting] = adapter("bamboohr").parseList(JSON.stringify({ result: [{ id: "12", jobOpeningName: "Technician", departmentLabel: "Lab", location: { city: "Boston", state: "MA" } }] }), "acme");
    expect(posting === undefined ? null : adapter("bamboohr").detailUrl("acme", posting)).toBe(`${vendorOrigin("bamboohr", "acme")}/careers/12/detail`);
    const detail = adapter("bamboohr").parseDetail(JSON.stringify({ result: { jobOpening: { description: "<p>Work.</p>", datePosted: "2026-09-16", compensation: "Range: $170,000 - $220,000" } } }));
    expect(detail).toEqual({ descriptionHtml: "<p>Work.</p>", postedOn: "2026-09-16", pay: "Range: $170,000 - $220,000" });
    expect(adapter("bamboohr").parseDetail(JSON.stringify({ result: { jobOpening: { jobOpeningName: "x" } } }))).toBeNull();
  });

  test("BambooHR's change stamp moves when what its list shows moves", () => {
    const stamp = (title: string): string | null | undefined =>
      adapter("bamboohr").parseList(JSON.stringify({ result: [{ id: "12", jobOpeningName: title, departmentLabel: "Lab", location: { city: "Boston", state: "MA" } }] }), "acme")[0]?.changeStamp;
    expect(stamp("Technician")).toBe(stamp("Technician"));
    expect(stamp("Technician")).not.toBe(stamp("Senior Technician"));
    expect(stamp("Technician")).not.toBeNull();
  });

  test("Workable reads its shortcode, place parts and telecommuting flag", () => {
    const [posting] = adapter("workable").parseList(JSON.stringify({ jobs: [{ shortcode: "AB12", title: "Coach", city: "Vienna", country: "Austria", telecommuting: true, url: `${vendorOrigin("workable", "acme")}/j/AB12`, published_on: "2026-11-01" }] }), "acme");
    expect(posting).toMatchObject({ sourceId: "AB12", place: "Vienna, Austria", remote: true, postedOn: "2026-11-01" });
  });

  test("Breezy reads its remote flag and published date", () => {
    const [posting] = adapter("breezy").parseList(JSON.stringify([{ id: "z9", name: "Scientist", location: { name: "Remote", is_remote: true }, published_date: "2026-10-30T00:00:00Z", url: `${vendorOrigin("breezy", "acme")}/p/z9` }]), "acme");
    expect(posting).toMatchObject({ sourceId: "z9", remote: true, postedOn: "2026-10-30" });
  });

  test("an empty list is an empty list, not an error", () => {
    expect(adapter("bamboohr").parseList(JSON.stringify({ result: [] }), "acme")).toEqual([]);
    expect(adapter("breezy").parseList("[]", "acme")).toEqual([]);
  });
});
