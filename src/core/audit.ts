import { DoorError, asFields, asList, flagField, textField, textOrNullField } from "./door.ts";
import { daysBetween } from "./dates.ts";
import { institutionsAgree, normalAddress, titleWords } from "./merge.ts";

export interface Captured {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly institution: string;
  readonly lab: string | null;
  readonly strict: boolean;
  readonly firstPublic: string | null;
  readonly addresses: readonly string[];
}

export interface Listed {
  readonly employer: string;
  readonly title: string;
  readonly lab: string | null;
  readonly foundOn: string;
  readonly address?: string;
}

export function parseCapture(raw: unknown): readonly Captured[] {
  return asList(raw, "capture").map((entry, index): Captured => {
    const where = `capture[${index}]`;
    const fields = asFields(entry, where);
    return {
      id: textField(fields, "id", where),
      kind: textField(fields, "kind", where),
      title: textField(fields, "title", where),
      institution: textField(fields, "institution", where),
      lab: textOrNullField(fields, "lab", where),
      strict: flagField(fields, "strict", where),
      firstPublic: textOrNullField(fields, "firstPublic", where),
      addresses: asList(fields["addresses"] ?? [], `${where}.addresses`).map((address, at) => {
        if (typeof address !== "string") {
          throw new DoorError(`${where}.addresses[${at}]`, "expected text");
        }
        return address;
      }),
    };
  });
}

export const AUDIT_TITLE_WORDS = 2;
export const AUDIT_TITLE_SHARE = 0.4;

const NOT_A_NAME = new Set(["school", "department", "dept", "center", "centre", "institute", "institut", "laboratory", "lab", "labs", "group", "unit", "faculty", "division", "team", "program", "programme", "college"]);

function namesIn(lab: string | null): readonly string[] {
  const text = lab ?? "";
  const candidates = [text.split(/[\s(,/]+/)[0] ?? "", /\(\s*([^\s)]+)/.exec(text)?.[1] ?? ""];
  return candidates.filter((word) => /^[A-Z\u00C0-\u00DD][A-Za-z\u00DF-\u024F'-]{2,}$/.test(word) && word !== word.toUpperCase() && !NOT_A_NAME.has(word.toLowerCase())).map((word) => word.toLowerCase());
}

function bracketedWords(lab: string | null): readonly string[] {
  const inside = /\(([^)]+)\)/.exec(lab ?? "")?.[1] ?? "";
  return inside.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
}

function wordsOf(text: string): ReadonlySet<string> {
  return new Set(text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^a-z0-9]+/).filter((word) => word !== ""));
}

export function isTheOpening(captured: Captured, listed: Listed): boolean {
  const own = listed.address === undefined ? null : normalAddress(listed.address);
  if (own !== null && captured.addresses.some((address) => normalAddress(address) === own)) {
    return true;
  }
  if (!institutionsAgree(captured.institution, listed.employer)) {
    return false;
  }
  const words = wordsOf(`${listed.title} ${listed.lab ?? ""}`);
  if (namesIn(captured.lab).some((name) => words.has(name))) {
    return true;
  }
  const bracketed = bracketedWords(captured.lab);
  if (bracketed.length >= 2 && bracketed.every((word) => words.has(word))) {
    return true;
  }
  const a = titleWords(captured.title);
  const b = titleWords(listed.title);
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared >= AUDIT_TITLE_WORDS && shared / new Set([...a, ...b]).size >= AUDIT_TITLE_SHARE;
}

export interface Estimate {
  readonly total: number;
  readonly low: number;
  readonly high: number;
}

export interface AuditResult {
  readonly captured: number;
  readonly strict: number;
  readonly listed: number;
  readonly matched: number;
  readonly matchedStrict: number;
  readonly recall: number;
  readonly recallStrict: number;
  readonly leadDays: readonly number[];
  readonly medianLeadDays: number | null;
  readonly missed: readonly string[];
  readonly estimate: Estimate | null;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function chapman(captured: number, listed: number, matched: number): Estimate | null {
  if (matched < 1) {
    return null;
  }
  const total = ((captured + 1) * (listed + 1)) / (matched + 1) - 1;
  const variance = ((captured + 1) * (listed + 1) * (captured - matched) * (listed - matched)) / ((matched + 1) ** 2 * (matched + 2));
  const spread = 1.96 * Math.sqrt(variance);
  return { total: Math.round(total), low: Math.max(Math.round(total - spread), captured + listed - matched), high: Math.round(total + spread) };
}

export function audit(capture: readonly Captured[], listing: readonly Listed[]): AuditResult {
  const used = new Set<number>();
  const found = capture.map((entry) => {
    const candidates = listing.flatMap((candidate, index) => (!used.has(index) && isTheOpening(entry, candidate) ? [{ index, foundOn: candidate.foundOn, same: candidate.title === entry.title }] : [])).sort((left, right) => Number(right.same) - Number(left.same) || left.foundOn.localeCompare(right.foundOn));
    const first = candidates[0];
    if (first !== undefined) {
      used.add(first.index);
    }
    return { entry, foundOn: first?.foundOn ?? null };
  });
  const matched = found.filter((item) => item.foundOn !== null);
  const leadDays = matched.flatMap((item) => (item.entry.firstPublic === null || item.foundOn === null ? [] : [daysBetween(item.entry.firstPublic, item.foundOn)]));
  const strict = capture.filter((entry) => entry.strict).length;
  const matchedStrict = matched.filter((item) => item.entry.strict).length;
  if (capture.length === 0) {
    throw new DoorError("capture", "expected at least one opening");
  }
  return {
    captured: capture.length,
    strict,
    listed: listing.length,
    matched: matched.length,
    matchedStrict,
    recall: matched.length / capture.length,
    recallStrict: strict === 0 ? 0 : matchedStrict / strict,
    leadDays,
    medianLeadDays: median(leadDays),
    missed: found.filter((item) => item.foundOn === null).map((item) => item.entry.id),
    estimate: chapman(capture.length, listing.length, matched.length),
  };
}
