import { describe, expect, test } from "vitest";
import { addressOfPage, hostViolations, htmlViolations, imageViolations, pngDimensions, rolePageViolations, sitemapViolations, sizeViolations, storageViolations } from "../workshop/dist-rules.ts";

const goodPage = (extra = "", heading = "<h1>Jobs</h1>"): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Jobs | BCI.JOBS</title><meta name="description" content="Every open role."><link rel="canonical" href="https://bci.jobs/"><meta property="og:image" content="https://bci.jobs/og/index.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">${extra}</head><body>${heading}</body></html>`;

function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

describe("every page says what it is", () => {
  test("a good page passes", () => {
    expect(htmlViolations("index.html", goodPage())).toEqual([]);
  });

  test("two headings are refused", () => {
    expect(htmlViolations("index.html", goodPage("", "<h1>A</h1><h1>B</h1>"))[0]?.message).toContain("2 <h1>");
  });

  test("no heading is refused", () => {
    expect(htmlViolations("index.html", goodPage("", ""))[0]?.message).toContain("0 <h1>");
  });

  test("a missing title is refused", () => {
    expect(htmlViolations("index.html", goodPage().replace("<title>Jobs | BCI.JOBS</title>", ""))[0]?.message).toContain("title");
  });

  test("a missing description is refused", () => {
    expect(htmlViolations("index.html", goodPage().replace('<meta name="description" content="Every open role.">', ""))[0]?.message).toContain("description");
  });

  test("a canonical that is not the page's own address is refused", () => {
    expect(htmlViolations("index.html", goodPage().replace('href="https://bci.jobs/"', 'href="https://bci.jobs/other/"'))[0]?.message).toContain("Canonical");
  });

  test("a role page at an address outside /role/<words>/ is refused", () => {
    const page = goodPage().replace("https://bci.jobs/", "https://bci.jobs/role/Bad_Slug/");
    expect(htmlViolations("role/Bad_Slug/index.html", page).some((v) => v.message.includes("not /role/"))).toBe(true);
  });

  test("a role page at a proper address passes", () => {
    const page = goodPage().replace("https://bci.jobs/", "https://bci.jobs/role/neuralink-test-engineer/");
    expect(htmlViolations("role/neuralink-test-engineer/index.html", page)).toEqual([]);
  });

  describe("job markup", () => {
    const posting = (over: Record<string, unknown> = {}): string =>
      `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Neural Engineer", description: "<h3>About</h3><p>We build &amp; ship.</p><ul><li>Python</li></ul>", datePosted: "2026-11-20", directApply: false, ...over }).replace(/</g, "\\u003c")}</script>`;
    const body = '<h1>Neural Engineer</h1><div class="desc"><h2>About</h2><p>We build &amp; ship.</p><ul><li>Python</li></ul></div>';
    const rolePage = (markup: string, content = body): string => goodPage(markup, content).replace("https://bci.jobs/", "https://bci.jobs/role/neural-engineer/");
    const file = "role/neural-engineer/index.html";

    test("a role page whose markup repeats its title and text passes", () => {
      expect(htmlViolations(file, rolePage(posting()))).toEqual([]);
    });

    test("markup anywhere but a single role's page is refused", () => {
      expect(htmlViolations("index.html", goodPage(posting()))[0]?.message).toContain("only on a single role's page");
    });

    test("a title that is not the page's, text a visitor cannot read, a salary, an expiry and a direct apply claim are each refused", () => {
      expect(htmlViolations(file, rolePage(posting({ title: "Senior Neural Engineer" })))[0]?.message).toContain("is not the page's title");
      expect(htmlViolations(file, rolePage(posting({ description: "<p>Hidden pitch.</p>" })))[0]?.message).toContain("not text on the page");
      expect(htmlViolations(file, rolePage(posting({ baseSalary: { value: 1 } })))[0]?.message).toContain("baseSalary");
      expect(htmlViolations(file, rolePage(posting({ validThrough: "2027-01-01" })))[0]?.message).toContain("validThrough");
      expect(htmlViolations(file, rolePage(posting({ validThrough: "2027-01-01" }), `${body}<p>Apply by 2027-01-02</p>`))[0]?.message).toContain("validThrough");
      expect(htmlViolations(file, rolePage(posting({ directApply: true })))[0]?.message).toContain("directApply false");
    });

    test("an expiry the page itself states as its Apply by day passes", () => {
      expect(htmlViolations(file, rolePage(posting({ validThrough: "2027-01-01" }), `${body}<dl><dt>Apply by</dt><dd>2027-01-01</dd></dl>`))).toEqual([]);
    });

    test("a closed role with markup is refused", () => {
      expect(htmlViolations(file, rolePage(posting(), `${body}<p>This role closed on Nov 24 and is no longer open.</p>`))[0]?.message).toContain("closed role carries job markup");
    });
  });

  test("a second Apply button is refused", () => {
    const page = goodPage("", '<h1>Role</h1><a data-apply href="/out/a" rel="nofollow noopener">Apply</a><a data-apply href="/out/a" rel="nofollow noopener">Apply</a>');
    expect(htmlViolations("index.html", page)[0]?.message).toContain("2 Apply buttons");
  });

  test("an Apply button that goes straight to the employer, or without nofollow, is refused", () => {
    const direct = goodPage("", '<h1>Role</h1><a data-apply href="https://example.com/a" rel="nofollow">Apply</a>');
    expect(htmlViolations("index.html", direct)[0]?.message).toContain("must go to /out/<slug>");
    const followed = goodPage("", '<h1>Role</h1><a data-apply href="/out/a" rel="noopener">Apply</a>');
    expect(htmlViolations("index.html", followed)[0]?.message).toContain("must go to /out/<slug>");
  });

  test("a slice page with too few roles, or without the link into the list, is refused", () => {
    const rows = (count: number): string => '<a class="row" href="/role/x/">r</a>'.repeat(count);
    const link = '<a class="u" href="/?f=mod%3AEEG">Search and filter every open role</a>';
    const slice = (body: string): string => goodPage("", `<h1>EEG jobs</h1>${body}`).replace("https://bci.jobs/", "https://bci.jobs/jobs/modality/eeg/");
    const file = "jobs/modality/eeg/index.html";
    expect(htmlViolations(file, slice(rows(5) + link))).toEqual([]);
    expect(htmlViolations(file, slice(rows(4) + link))[0]?.message).toContain("lists 4 roles");
    expect(htmlViolations(file, slice(rows(5)))[0]?.message).toContain("link into the filtered list");
  });

  test("a closed role that offers Apply is refused", () => {
    const page = goodPage("", '<h1>Role</h1><p>This role closed on Nov 24 and is no longer open.</p><a data-apply href="/out/a" rel="nofollow noopener">Apply</a>');
    expect(htmlViolations("index.html", page)[0]?.message).toContain("closed role");
  });

  test("addresses are read from the file's place", () => {
    expect(addressOfPage("role/x/index.html")).toBe("/role/x/");
    expect(addressOfPage("index.html")).toBe("/");
    expect(addressOfPage("404.html")).toBe("/404/");
  });
});

describe("every address has a link image of exactly 1200x630", () => {
  test("a PNG of the right size passes", () => {
    expect(imageViolations("index.html", "/og/index.png", pngBytes(1200, 630))).toEqual([]);
  });

  test("a PNG of another size is refused with its size", () => {
    expect(imageViolations("index.html", "/og/index.png", pngBytes(1200, 628))[0]?.message).toContain("1200x628");
  });

  test("a missing image is refused", () => {
    expect(imageViolations("index.html", "/og/x.png", undefined)[0]?.message).toContain("not built");
  });

  test("something that is not a PNG is refused", () => {
    expect(imageViolations("index.html", "/og/x.png", new Uint8Array(40))[0]?.message).toContain("not a PNG");
    expect(pngDimensions(new Uint8Array(4))).toBeUndefined();
  });
});

describe("no page asks another host for anything", () => {
  test("a stylesheet, script, image or font from another host in the html is refused", () => {
    expect(hostViolations("index.html", "html", '<link rel="stylesheet" href="https://fonts.googleapis.com/css2">')).toHaveLength(1);
    expect(hostViolations("index.html", "html", '<script src="https://cdn.example.net/a.js"></script>')).toHaveLength(1);
    expect(hostViolations("index.html", "html", '<img src="https://images.example.net/a.png">')).toHaveLength(1);
  });

  test("an outbound link and the canonical are not requests", () => {
    expect(hostViolations("index.html", "html", '<a href="https://example.com/jobs/x">Apply</a><link rel="canonical" href="https://other.example/">')).toEqual([]);
  });

  test("a url() or @import in a stylesheet is refused", () => {
    expect(hostViolations("a.css", "css", "@font-face{src:url(https://fonts.gstatic.com/a.woff2)}")).toHaveLength(1);
    expect(hostViolations("a.css", "css", '@import "https://fonts.googleapis.com/x";')).toHaveLength(1);
    expect(hostViolations("a.css", "css", "a{background:url(/_astro/a.png)}")).toEqual([]);
  });

  test("a fetch of another host in a script is refused", () => {
    expect(hostViolations("a.js", "js", 'fetch("https://analytics.example.net/collect")')).toHaveLength(1);
    expect(hostViolations("a.js", "js", 'const ns="http://www.w3.org/2000/svg"')).toEqual([]);
  });
});

describe("the site keeps nothing", () => {
  test("a shipped script that sets a cookie or uses storage is refused", () => {
    expect(storageViolations("a.js", 'document.cookie="a=1"')).toHaveLength(1);
    expect(storageViolations("a.js", 'localStorage.setItem("a","1")')).toHaveLength(1);
    expect(storageViolations("a.js", "navigator.serviceWorker.register()")).toHaveLength(1);
    expect(storageViolations("a.js", "const a = 1")).toEqual([]);
  });
});

describe("the list page stays small", () => {
  const budget = { firstView: 100, html: 40, script: 30, font: 60 };
  const fine = { htmlGzip: 10, cssGzip: 10, scriptGzip: 10, rolesGzip: 50, fontBytes: 40 };

  test("figures inside the budget pass", () => {
    expect(sizeViolations(fine, budget)).toEqual([]);
  });

  test("a pre-rendered list that bloats the first response is refused with the fix", () => {
    expect(sizeViolations({ ...fine, htmlGzip: 60 }, budget).some((v) => v.message.includes("Render only the first page"))).toBe(true);
  });

  test("a script over its budget is refused", () => {
    expect(sizeViolations({ ...fine, scriptGzip: 31, rolesGzip: 10 }, budget)[0]?.message).toContain("Script");
  });

  test("a first view over its budget is refused", () => {
    expect(sizeViolations({ ...fine, rolesGzip: 90 }, budget)[0]?.message).toContain("first view");
  });
});

describe("a role page stays small", () => {
  test("pages at or under the budget pass, one byte over is refused with the fix and its address", () => {
    expect(rolePageViolations([{ page: "role/a/index.html", gzip: 5120 }], 5120)).toEqual([]);
    const found = rolePageViolations([{ page: "role/a/index.html", gzip: 100 }, { page: "role/b/index.html", gzip: 5121 }], 5120);
    expect(found).toHaveLength(1);
    expect(found[0]?.file).toBe("role/b/index.html");
    expect(found[0]?.message).toContain("html-door");
  });
});

describe("the sitemap tells the truth", () => {
  const sitemap = (entries: string): string => `<urlset>${entries}</urlset>`;
  const entry = (path: string, lastmod = "2026-11-24T00:00:00Z"): string => `<url><loc>https://bci.jobs${path}</loc><lastmod>${lastmod}</lastmod></url>`;

  test("a sitemap that matches the pages passes", () => {
    expect(sitemapViolations(sitemap(entry("/") + entry("/role/a/")), ["/", "/role/a/"], ["/joined/"])).toEqual([]);
  });

  test("an indexable page that is missing is refused", () => {
    expect(sitemapViolations(sitemap(entry("/")), ["/", "/role/a/"], [])[0]?.message).toContain("missing");
  });

  test("a noindex page that is listed is refused", () => {
    expect(sitemapViolations(sitemap(entry("/") + entry("/joined/")), ["/"], ["/joined/"])[0]?.message).toContain("noindex");
  });

  test("an entry with no lastmod, or one in the future, is refused", () => {
    expect(sitemapViolations(sitemap("<url><loc>https://bci.jobs/</loc></url>"), ["/"], [])[0]?.message).toContain("lastmod");
    expect(sitemapViolations(sitemap(entry("/", "2999-01-01T00:00:00Z")), ["/"], [])[0]?.message).toContain("future");
  });
});
