import { describe, expect, test } from "vitest";
import partsJson from "../parts.json";
import forbiddenWords from "../workshop/forbidden-words.json";
import { renderOutputs, staleOutputs } from "../workshop/generated.ts";
import { parsePartsTable } from "../workshop/parts.ts";
import { employerTextViolations, identityViolations, importViolations, sha256, wiringViolations } from "../workshop/rules.ts";

const table = parsePartsTable(partsJson);

describe("the code's map is checked on every import", () => {
  test("a pure part importing from the site is refused, and the message names both parts", () => {
    const found = importViolations(table, "src/core/dates.ts", 'import { Layout } from "../site/link-image.ts";\nexport const planted = Layout;\n');
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("core (src/core)");
    expect(found[0]?.message).toContain("site (src/site)");
  });

  test("a part importing a package its row does not list is refused", () => {
    const found = importViolations(table, "src/core/dates.ts", 'import satori from "satori";\nexport const planted = satori;\n');
    expect(found[0]?.message).toContain("parts.json does not list");
  });

  test("a node built-in in a pure part is refused", () => {
    const found = importViolations(table, "src/core/dates.ts", 'import { readFileSync } from "node:fs";\nexport const planted = readFileSync;\n');
    expect(found).toHaveLength(1);
  });

  test("an import the table allows passes", () => {
    expect(importViolations(table, "src/browser/list-page.ts", 'import { PAGE_SIZE } from "../core/filter.ts";\nexport const planted = PAGE_SIZE;\n')).toEqual([]);
  });

  test("the browser may not reach into the data seam", () => {
    const found = importViolations(table, "src/browser/list-page.ts", 'import { loadRoles } from "../data/source.ts";\nexport const planted = loadRoles;\n');
    expect(found).toHaveLength(1);
  });

  test("a page template's script imports are checked too", () => {
    const found = importViolations(table, "src/site/Layout.astro", '---\n---\n<script>\n  import "../data/source.ts";\n</script>\n');
    expect(found).toHaveLength(1);
  });

  test("a file in no part is refused", () => {
    expect(importViolations(table, "scratch/loose.ts", "export const planted = 1;\n")).toHaveLength(1);
  });
});

describe("the owner's setup stays out of the repository", () => {
  const plantedHashes = new Set([sha256("plantedname")]);

  test("a forbidden word is refused wherever it hides", () => {
    expect(identityViolations("src/core/x.ts", "const owner = 'PlantedName';", plantedHashes)).toHaveLength(1);
    expect(identityViolations("docs/x.md", "ssh plantedname-box", plantedHashes)).toHaveLength(1);
    expect(identityViolations("docs/x.md", "/Users/plantedname/work", plantedHashes)).toHaveLength(1);
  });

  test("an ordinary sentence passes", () => {
    expect(identityViolations("docs/x.md", "Every open role at brain computer interface companies.", plantedHashes)).toEqual([]);
  });

  test("an email address is refused, a placeholder on example.com is not", () => {
    expect(identityViolations("src/core/x.ts", `contact: ${["someone", "somewhere.org"].join("@")}`, plantedHashes)).toHaveLength(1);
    expect(identityViolations("src/core/x.ts", "placeholder name@example.com", plantedHashes)).toEqual([]);
    expect(identityViolations("PLAN.md", `from ${["weekly", "bci.jobs"].join("@")}`, plantedHashes)).toEqual([]);
  });

  test("the real list holds only hashes and refuses nothing ordinary", () => {
    const hashes = new Set(forbiddenWords.hashes);
    expect(hashes.size).toBeGreaterThanOrEqual(7);
    expect(identityViolations("PLAN.md", "Subscribe adapter, role pages, link images, sitemap, filters.", hashes)).toEqual([]);
  });
});

describe("generated files are never hand edited", () => {
  test("a hand edit to a generated note is reported stale", () => {
    const outputs = renderOutputs(table);
    const edited = (path: string): string | undefined => (path === "src/core/_PART.md" ? `${outputs[path] ?? ""}hand edit` : outputs[path]);
    expect(staleOutputs(outputs, edited)).toEqual(["src/core/_PART.md"]);
  });

  test("no generated note sits where the site would serve it as a page", () => {
    const served = Object.keys(renderOutputs(table)).filter((path) => path.startsWith("src/pages/") && !(path.split("/").at(-1) ?? "").startsWith("_"));
    expect(served).toEqual([]);
  });

  test("a missing generated note is reported", () => {
    const outputs = renderOutputs(table);
    expect(staleOutputs(outputs, () => undefined).length).toBe(Object.keys(outputs).length);
  });

  test("changing the table changes the notes", () => {
    const changed = parsePartsTable({ ...partsJson, parts: partsJson.parts.map((part) => (part.name === "core" ? { ...part, holds: "Something else entirely." } : part)) });
    expect(renderOutputs(changed)["src/core/_PART.md"]).toContain("Something else entirely.");
    expect(renderOutputs(table)["src/core/_PART.md"]).not.toContain("Something else entirely.");
  });

  test("a table that names a part that does not exist is refused", () => {
    expect(() => parsePartsTable({ ...partsJson, parts: partsJson.parts.map((part) => (part.name === "core" ? { ...part, uses: ["nowhere"] } : part)) })).toThrow("not a part");
  });
});

describe("the three wires are checked", () => {
  const good = { preCommit: "exec pnpm check", wranglerConfig: '"command": "pnpm check && pnpm build:production" "account_id": "a" "account_id": "a"', claudeSettings: "before-edit after-edit", hooksPath: ".githooks", inCi: false };

  test("a fully wired repository passes", () => {
    expect(wiringViolations(good)).toEqual([]);
  });

  test("each missing wire is refused with the file to fix", () => {
    expect(wiringViolations({ ...good, preCommit: undefined })[0]?.file).toBe(".githooks/pre-commit");
    expect(wiringViolations({ ...good, wranglerConfig: '"command": "pnpm build"' })[0]?.file).toBe("wrangler.jsonc");
    expect(wiringViolations({ ...good, wranglerConfig: '"command": "pnpm check" "account_id": "a"' })[0]?.message).toContain("account_id must be pinned");
    const scheduled = { ...good, crons: ["0 3 * * *"] };
    expect(wiringViolations({ ...scheduled, wranglerConfig: `${good.wranglerConfig} "0 3 * * *" "0 3 * * *"` })).toEqual([]);
    expect(wiringViolations({ ...scheduled, wranglerConfig: `${good.wranglerConfig} "0 3 * * *"` })[0]?.message).toContain("both the default and the production");
    const routed = { ...good, workerPaths: ["/status"] };
    expect(wiringViolations({ ...routed, wranglerConfig: `${good.wranglerConfig} "/status"` })).toEqual([]);
    expect(wiringViolations(routed)[0]?.message).toContain("run_worker_first");
    expect(wiringViolations({ ...good, claudeSettings: "{}" })[0]?.file).toBe(".claude/settings.json");
    expect(wiringViolations({ ...good, hooksPath: "" })[0]?.message).toContain("core.hooksPath");
  });

  test("the git hook path is not asked of a CI machine", () => {
    expect(wiringViolations({ ...good, hooksPath: undefined, inCi: true })).toEqual([]);
  });
});

describe("an employer's text is never injected as markup", () => {
  test("set:html or innerHTML in the role page is refused, and the same word elsewhere is not this rule's business", () => {
    const planted = '<div class="desc" set:html={role.description}></div>';
    expect(employerTextViolations("src/site/RoleView.astro", planted)[0]?.message).toContain("set:html");
    expect(employerTextViolations("src/core/describe.ts", "target.innerHTML = text;")[0]?.message).toContain("innerHTML");
    expect(employerTextViolations("src/site/ListView.astro", planted)).toEqual([]);
    expect(employerTextViolations("src/site/RoleView.astro", "<p>{block.text}</p>")).toEqual([]);
  });
});
