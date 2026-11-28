import labPagesFile from "../data/lab-pages.json" with { type: "json" };
import captureFile from "../fixtures/academic/audit-gold.json" with { type: "json" };
import { isTheOpening, parseCapture } from "../src/core/audit.ts";
import { parseLabPages } from "../src/core/lab-pages.ts";
import { normalAddress } from "../src/core/merge.ts";
import { parseRoleDocument } from "../src/core/parse.ts";
import { isOpen, type Position, type Role } from "../src/core/role.ts";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { fetchLive } from "./live-fetch.ts";

const origin = process.argv.includes("--origin") ? (process.argv[process.argv.indexOf("--origin") + 1] ?? SITE_ORIGIN) : SITE_ORIGIN;
const WANT: readonly (readonly [Position, number])[] = [["Postdoc", 4], ["PhD place", 2], ["Faculty", 1], ["Staff", 1]];
const FIRST = 10;
const SOURCES_THAT_NAME_THE_OPENING = /^(?!leads:|lab-door:)/;

const today = new Date().toISOString().slice(0, 10);
const snapshot = await fetchLive(`${origin}/snapshot.json`);
if (snapshot.status !== 200) {
  console.error(`${origin}/snapshot.json answered ${snapshot.status}.`);
  process.exit(1);
}
const capture = parseCapture(captureFile);
const studyPages = new Set(parseLabPages(labPagesFile).map((page) => normalAddress(page.url)));
const academic = parseRoleDocument(JSON.parse(snapshot.text))
  .roles.filter((role) => role.kind === "academic" && isOpen(role))
  .sort((left, right) => (left.listedOn < right.listedOn ? 1 : left.listedOn > right.listedOn ? -1 : left.id.localeCompare(right.id)));
const first = academic.slice(0, FIRST);

interface Verdict {
  readonly role: Role;
  readonly problems: readonly string[];
}

async function judge(role: Role): Promise<Verdict> {
  const problems: string[] = [];
  if (role.applyUrl.startsWith("mailto:")) {
    problems.push("the apply address is an email, which cannot be opened to see it is real");
  } else {
    const answer = await fetchLive(role.applyUrl, true);
    if (answer.status !== 200) {
      problems.push(`its apply address answers ${answer.status}`);
    }
  }
  if (role.deadline !== null && role.deadline < today) {
    problems.push(`its closing date ${role.deadline} has passed`);
  }
  const inCapture = capture.some((entry) => isTheOpening(entry, { employer: role.employer, title: role.title, lab: role.lab, foundOn: today, address: role.applyUrl }));
  if (!inCapture && !studyPages.has(normalAddress(role.applyUrl)) && !SOURCES_THAT_NAME_THE_OPENING.test(role.id)) {
    problems.push("it is not in the capture, not a page the study read and not from a source that names the opening itself");
  }
  return { role, problems };
}

const verdicts = await Promise.all(first.map(judge));
const shortfalls: string[] = [];
if (academic.length < FIRST) {
  shortfalls.push(`only ${academic.length} academic roles are open, ${FIRST} are needed`);
}
for (const [position, wanted] of WANT) {
  const have = first.filter((role) => role.position === position).length;
  if (have < wanted) {
    shortfalls.push(`${have} of the first ${FIRST} are ${position}, ${wanted} are needed`);
  }
}
for (const verdict of verdicts.filter((item) => item.problems.length > 0)) {
  shortfalls.push(`${verdict.role.title} (${verdict.role.employer}): ${verdict.problems.join("; ")}`);
}

console.log(`${origin}: ${academic.length} open academic roles; the first ${first.length}, newest first:`);
for (const verdict of verdicts) {
  console.log(`  ${verdict.problems.length === 0 ? "ok  " : "FAIL"} ${verdict.role.position ?? "-"} | ${verdict.role.title.slice(0, 60)} | ${verdict.role.employer.slice(0, 32)}`);
}
if (shortfalls.length > 0) {
  console.error(`\nThe first ten academic roles a visitor sees are not yet real and open:\n- ${shortfalls.join("\n- ")}`);
  process.exit(1);
}
console.log("\nThe first ten academic roles a visitor sees are real and open today.");
