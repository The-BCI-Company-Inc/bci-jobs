import captureFile from "../fixtures/academic/audit-gold.json" with { type: "json" };
import { audit, parseCapture, type AuditResult, type Listed } from "../src/core/audit.ts";
import { asFields, textField } from "../src/core/door.ts";
import { parseRoleDocument } from "../src/core/parse.ts";
import { isOpen } from "../src/core/role.ts";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { fetchLive } from "./live-fetch.ts";
import { fileExists, readText } from "./repository.ts";

function option(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
}

const useFixture = process.argv.includes("--fixture");
const asJson = process.argv.includes("--json");
const captureAddress = option("--capture");
const listingName = option("--listing") ?? (useFixture ? "same" : "live");

function readCapture(): unknown {
  if (useFixture) {
    return captureFile;
  }
  if (captureAddress === undefined || !fileExists(captureAddress)) {
    console.error("Name the capture to audit with --capture <file>, or use --fixture for the first one (the study's 83 openings).");
    process.exit(1);
  }
  const parsed: unknown = JSON.parse(readText(captureAddress));
  return parsed;
}

async function liveListing(): Promise<readonly Listed[]> {
  const response = await fetchLive(`${SITE_ORIGIN}/snapshot.json`);
  if (response.status !== 200) {
    console.error(`${SITE_ORIGIN}/snapshot.json answered ${response.status}.`);
    process.exit(1);
  }
  const document = parseRoleDocument(JSON.parse(response.text));
  return document.roles
    .filter((role) => role.kind === "academic" && isOpen(role))
    .map((role) => ({ employer: role.employer, title: role.title, lab: role.lab, foundOn: (role.foundAt ?? role.listedOn).slice(0, 10), address: role.applyUrl }));
}

const capture = parseCapture(readCapture());
const listing: readonly Listed[] =
  listingName === "same"
    ? capture.map((entry) => ({ employer: entry.institution, title: entry.title, lab: entry.lab, foundOn: entry.firstPublic ?? "2026-11-28" }))
    : listingName === "empty"
      ? []
      : listingName === "live"
        ? await liveListing()
        : parseListing(JSON.parse(readText(listingName)));

function parseListing(raw: unknown): readonly Listed[] {
  if (!Array.isArray(raw)) {
    throw new Error("a listing file is a list of {employer, title, lab, foundOn}");
  }
  return raw.map((entry: unknown, index) => {
    const fields = asFields(entry, `listing[${index}]`);
    const lab = fields["lab"];
    return { employer: textField(fields, "employer", "listing"), title: textField(fields, "title", "listing"), lab: typeof lab === "string" ? lab : null, foundOn: textField(fields, "foundOn", "listing") };
  });
}

const result: AuditResult = audit(capture, listing);

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

if (asJson) {
  console.log(JSON.stringify({ recall: result.recall, recall_strict: result.recallStrict, median_lead_days: result.medianLeadDays, captured: result.captured, listed: result.listed, matched: result.matched, estimate: result.estimate, missed: result.missed }));
} else {
  console.log(`capture: ${result.captured} openings (${result.strict} strict); listing: ${result.listed} open academic roles (${listingName})`);
  console.log(`recall: ${result.matched} of ${result.captured} (${percent(result.recall)}); strict ${result.matchedStrict} of ${result.strict} (${percent(result.recallStrict)})`);
  console.log(`lead: ${result.medianLeadDays === null ? "no dated pair yet" : `median ${result.medianLeadDays} days over ${result.leadDays.length} dated openings (first public to first found by us)`}`);
  console.log(result.estimate === null ? "estimate of what exists: none (no opening is in both)" : `estimate of what exists: about ${result.estimate.total} (${result.estimate.low} to ${result.estimate.high}); weak while few openings are in both`);
}
