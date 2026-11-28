import { DoorError } from "./door.ts";
import { daysBetween } from "./dates.ts";
import { personKey, sameInstitution, type Lab } from "./registry.ts";

export const SIGNAL_DAYS = 180;
export const MIN_OBSERVED_DAYS = 365;
export const MIN_AWARDED_LABS = 20;

export interface AwardStart {
  readonly person: string;
  readonly institution: string;
  readonly started: string;
}

export interface Posting {
  readonly employer: string;
  readonly title: string;
  readonly lab: string | null;
  readonly listedOn: string;
}

export function parseAwardStarts(jsonl: string): readonly AwardStart[] {
  return jsonl.split("\n").flatMap((line, index): AwardStart[] => {
    if (line.trim() === "") {
      return [];
    }
    const parsed: unknown = JSON.parse(line);
    if (typeof parsed !== "object" || parsed === null || !("kind" in parsed) || parsed.kind !== "award.started") {
      return [];
    }
    const detail: unknown = "detail" in parsed ? parsed.detail : null;
    if (typeof detail !== "object" || detail === null || !("person" in detail) || !("institution" in detail) || !("started" in detail)) {
      throw new DoorError(`events line ${index + 1}`, "an award.started event without a person, an institution and a day");
    }
    const { person, institution, started } = detail;
    if (typeof person !== "string" || typeof institution !== "string" || typeof started !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(started)) {
      throw new DoorError(`events line ${index + 1}`, "an award.started event whose person, institution or day is not text");
    }
    return [{ person, institution, started }];
  });
}

function surnameOf(person: string): string {
  const key = personKey(person);
  return key === "" ? "" : (key.split("|")[0] ?? "");
}

function wordsOf(text: string): ReadonlySet<string> {
  return new Set(text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^a-z]+/).filter((word) => word !== ""));
}

export function postingDaysOf(lab: Lab, postings: readonly Posting[]): readonly string[] {
  const surname = surnameOf(lab.person);
  if (surname.length < 3) {
    return [];
  }
  return postings.filter((posting) => sameInstitution(lab.institution, posting.employer) && wordsOf(`${posting.title} ${posting.lab ?? ""}`).has(surname)).map((posting) => posting.listedOn);
}

export interface Group {
  readonly labs: number;
  readonly counted: number;
  readonly posted: number;
}

export interface Signal {
  readonly observedDays: number;
  readonly awarded: Group;
  readonly others: Group;
  readonly shareAwarded: number | null;
  readonly shareOthers: number | null;
  readonly answerable: boolean;
  readonly reason: string;
}

function share(group: Group): number | null {
  return group.counted === 0 ? null : group.posted / group.counted;
}

function within(days: readonly string[], from: string, days180: number): boolean {
  return days.some((day) => day >= from && daysBetween(from, day) <= days180);
}

export function fundingSignal(labs: readonly Lab[], awards: readonly AwardStart[], postings: readonly Posting[], from: string, to: string): Signal {
  const inWindow = awards.filter((award) => award.started >= from && award.started <= to);
  const startOf = new Map<number, string>();
  for (const award of inWindow) {
    const key = personKey(award.person);
    const index = labs.findIndex((lab) => key !== "" && personKey(lab.person) === key && sameInstitution(lab.institution, award.institution));
    const earliest = startOf.get(index);
    if (index >= 0 && (earliest === undefined || award.started < earliest)) {
      startOf.set(index, award.started);
    }
  }
  let awardedCounted = 0;
  let awardedPosted = 0;
  let otherLabs = 0;
  let otherCounted = 0;
  let otherPosted = 0;
  for (const [index, lab] of labs.entries()) {
    const started = startOf.get(index);
    const days = postingDaysOf(lab, postings);
    if (started !== undefined) {
      if (daysBetween(started, to) >= SIGNAL_DAYS) {
        awardedCounted += 1;
        awardedPosted += within(days, started, SIGNAL_DAYS) ? 1 : 0;
      }
      continue;
    }
    otherLabs += 1;
    if (daysBetween(from, to) >= SIGNAL_DAYS) {
      otherCounted += 1;
      otherPosted += within(days, from, SIGNAL_DAYS) ? 1 : 0;
    }
  }
  const awarded: Group = { labs: startOf.size, counted: awardedCounted, posted: awardedPosted };
  const others: Group = { labs: otherLabs, counted: otherCounted, posted: otherPosted };
  const observedDays = daysBetween(from, to);
  const answerable = observedDays >= MIN_OBSERVED_DAYS && awardedCounted >= MIN_AWARDED_LABS;
  const reason = answerable
    ? "enough labs and days to compare"
    : observedDays < MIN_OBSERVED_DAYS
      ? `only ${observedDays} of ${MIN_OBSERVED_DAYS} days have been kept`
      : `only ${awardedCounted} labs with a new award are old enough to count, ${MIN_AWARDED_LABS} are needed`;
  return { observedDays, awarded, others, shareAwarded: share(awarded), shareOthers: share(others), answerable, reason };
}

export function parseLabsCsv(csv: string): readonly Lab[] {
  const rows = csv.split("\n").filter((line) => line.trim() !== "").slice(1);
  return rows.map((line, index): Lab => {
    const cells = [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((match) => (match[1] ?? "").replace(/^"|"$/g, "").replace(/""/g, '"'));
    const rule = cells[3];
    if (rule !== "A" && rule !== "B" && rule !== "A+B") {
      throw new DoorError(`labs csv line ${index + 2}`, "expected a rule of A, B or A+B");
    }
    return { person: cells[0] ?? "", institution: cells[1] ?? "", country: cells[2] ?? "", rule, papers: Number(cells[4]), awards: Number(cells[5]), latest: cells[6] === "" ? null : (cells[6] ?? null) };
  });
}
