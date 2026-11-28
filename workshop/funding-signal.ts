import { parseAwardStarts, fundingSignal, parseLabsCsv, SIGNAL_DAYS, type Posting } from "../src/core/funding-signal.ts";
import { asFields, asList, textField } from "../src/core/door.ts";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { fetchLive } from "./live-fetch.ts";

async function read(path: string): Promise<string> {
  const answer = await fetchLive(`${SITE_ORIGIN}${path}`);
  if (answer.status !== 200) {
    console.error(`${SITE_ORIGIN}${path} answered ${answer.status}.`);
    process.exit(1);
  }
  return answer.text;
}

const events = await read("/data/events.jsonl");
const labs = parseLabsCsv(await read("/data/labs.csv"));
const roles = asList(asFields(JSON.parse(await read("/data/roles.json")), "roles.json")["roles"], "roles.json.roles");
const postings: Posting[] = roles.flatMap((entry, index) => {
  const role = asFields(entry, `roles[${index}]`);
  if (role["kind"] !== "academic") {
    return [];
  }
  return [{ employer: textField(role, "employer", "role"), title: textField(role, "title", "role"), lab: typeof role["lab"] === "string" ? role["lab"] : null, listedOn: textField(role, "listedOn", "role") }];
});
const awards = parseAwardStarts(events);
const first = awards.map((award) => award.started).sort()[0];
const to = new Date().toISOString().slice(0, 10);
const from = first ?? to;
const result = fundingSignal(labs, awards, postings, from, to);

const percent = (value: number | null): string => (value === null ? "none old enough" : `${Math.round(value * 100)}%`);
console.log(`${labs.length} registry labs, ${awards.length} award starts kept from ${from} to ${to} (${result.observedDays} days), ${postings.length} academic roles`);
console.log(`labs with a new award: ${result.awarded.labs}; old enough to count (${SIGNAL_DAYS} days): ${result.awarded.counted}; posted within ${SIGNAL_DAYS} days of the start: ${result.awarded.posted} (${percent(result.shareAwarded)})`);
console.log(`labs with none: ${result.others.labs}; counted over the first ${SIGNAL_DAYS} days: ${result.others.counted}; posted: ${result.others.posted} (${percent(result.shareOthers)})`);
console.log(result.answerable ? "The two shares can be compared." : `Not answerable yet: ${result.reason}.`);
