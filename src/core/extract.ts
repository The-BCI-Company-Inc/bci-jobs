import { positionOf } from "./academic.ts";
import { parsePlaces } from "./places.ts";
import { type Position } from "./role.ts";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;

function monthNumber(name: string): number {
  const lower = name.toLowerCase().replace(/\./g, "");
  return MONTHS.findIndex((month) => month === lower || (lower.length === 3 && month.startsWith(lower)) || (lower === "sept" && month === "september")) + 1;
}

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 ? date.toISOString().slice(0, 10) : null;
}

const MONTH_WORD = String.raw`(january|february|march|april|may|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?`;
const DAY_FIRST = new RegExp(String.raw`^(?:[a-z]+,\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH_WORD},?\s+(\d{4})`, "i");
const MONTH_FIRST = new RegExp(String.raw`^(?:[a-z]+,\s+)?${MONTH_WORD}\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})`, "i");
const NUMERIC = /^(\d{4})-(\d{2})-(\d{2})/;

export function dateAt(text: string): string | null {
  const numeric = NUMERIC.exec(text);
  if (numeric !== null) {
    return iso(Number(numeric[1]), Number(numeric[2]), Number(numeric[3]));
  }
  const dayFirst = DAY_FIRST.exec(text);
  if (dayFirst !== null) {
    return iso(Number(dayFirst[3]), monthNumber(dayFirst[2] ?? ""), Number(dayFirst[1]));
  }
  const monthFirst = MONTH_FIRST.exec(text);
  return monthFirst === null ? null : iso(Number(monthFirst[3]), monthNumber(monthFirst[1] ?? ""), Number(monthFirst[2]));
}

const DEADLINE_LABELS = /\b(final date|closing date|closes?(?: on)?|application deadline|deadline|apply by|applications? (?:are )?due(?: by)?|applications? close[sd]?(?: on)?|last date to apply)\b\s*(?:for applications)?\s*[:\-–]?\s*/gi;

export function deadlineOf(text: string): string | null {
  const flat = text.replace(/\s+/g, " ");
  for (const label of flat.matchAll(DEADLINE_LABELS)) {
    const start = label.index + label[0].length;
    const date = dateAt(flat.slice(start, start + 40));
    if (date !== null) {
      return date;
    }
  }
  return null;
}

const MONTH_NAMES = String.raw`(?:january|february|march|april|may|june|july|august|september|sept|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?`;
const DAY_MONTH = new RegExp(String.raw`^(?:[a-z]+,\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTH_NAMES})(?![a-z])`, "i");
const MONTH_DAY = new RegExp(String.raw`^(?:[a-z]+,\s+)?(${MONTH_NAMES})\s+(\d{1,2})(?:st|nd|rd|th)?(?![\d:])`, "i");

export function nextDay(month: number, day: number, after: string): string | null {
  const year = Number(after.slice(0, 4));
  const thisYear = iso(year, month, day);
  if (thisYear === null) {
    return null;
  }
  return thisYear >= after ? thisYear : iso(year + 1, month, day);
}

function yearlessAt(text: string, postedOn: string): string | null {
  const dayFirst = DAY_MONTH.exec(text);
  if (dayFirst !== null) {
    return nextDay(monthNumber(dayFirst[2] ?? ""), Number(dayFirst[1]), postedOn);
  }
  const monthFirst = MONTH_DAY.exec(text);
  return monthFirst === null ? null : nextDay(monthNumber(monthFirst[1] ?? ""), Number(monthFirst[2]), postedOn);
}

export function deadlineAfter(text: string, postedOn: string | null): string | null {
  const full = deadlineOf(text);
  if (full !== null || postedOn === null) {
    return full;
  }
  const flat = text.replace(/\s+/g, " ");
  for (const label of flat.matchAll(DEADLINE_LABELS)) {
    const start = label.index + label[0].length;
    const date = yearlessAt(flat.slice(start, start + 40), postedOn);
    if (date !== null) {
      return date;
    }
  }
  return null;
}

const AT_PLAIN = String.raw`(?:@|\s*\[\s*at\s*\]\s*|\s*\(\s*at\s*\)\s*|\s*\(\s*a\s*\)\s*)`;
const DOT_WORD = String.raw`(?:\.|\s*\[\s*dot\s*\]\s*|\s*\(\s*dot\s*\)\s*|\s+dot\s+)`;
const DOMAIN = String.raw`[a-z0-9-]+(?:${DOT_WORD}[a-z0-9-]+)*${DOT_WORD}[a-z]{2,}`;
const MARKED_EMAIL = new RegExp(String.raw`([a-z0-9][a-z0-9._%+-]{0,40})${AT_PLAIN}(${DOMAIN})`, "gi");
const SPOKEN_EMAIL = new RegExp(String.raw`\b([a-z0-9]+(?:[._-][a-z0-9]+)+)\s+at\s+(${DOMAIN})`, "gi");
const NOT_A_PERSON = /^(?:noreply|no-reply|donotreply|webmaster|postmaster|admin|info|help|support)$|-(?:unsubscribe|request|owner|bounces?)$/i;

function plainDomain(raw: string): string {
  return raw.replace(/\s*\[\s*dot\s*\]\s*|\s*\(\s*dot\s*\)\s*|\s+dot\s+/gi, ".").toLowerCase();
}

export interface Contact {
  readonly address: string;
  readonly at: number;
}

export function contactsOf(text: string): readonly Contact[] {
  const flat = text.replace(/\s+/g, " ");
  const seen = new Set<string>();
  const found: Contact[] = [];
  for (const match of [...flat.matchAll(MARKED_EMAIL), ...flat.matchAll(SPOKEN_EMAIL)].sort((left, right) => left.index - right.index)) {
    const local = (match[1] ?? "").toLowerCase();
    const address = `${local}@${plainDomain(match[2] ?? "")}`;
    if (!NOT_A_PERSON.test(local) && !seen.has(address)) {
      seen.add(address);
      found.push({ address, at: match.index });
    }
  }
  return found;
}

const APPLY_CUE = /\b(send|submit|email|e-mail|apply|application|applications|cv|resume)\b/i;

export function applyEmailOf(text: string): string | null {
  const flat = text.replace(/\s+/g, " ");
  const contacts = contactsOf(flat);
  const cued = contacts.find((contact) => APPLY_CUE.test(flat.slice(Math.max(0, contact.at - 80), contact.at)));
  return cued?.address ?? (contacts.length === 1 ? (contacts[0]?.address ?? null) : null);
}

const CAPITAL = String.raw`[A-ZÀ-Ý][\p{L}'’.-]*`;
const LABELLED_PLACE = new RegExp(String.raw`\b(?:location|place of work|work location|workplace)\s*[:–-]\s*((?:${CAPITAL}|of|de|la)(?:,?\s+(?:${CAPITAL}|of|de|la)){0,5})`, "iu");
const TITLE_PLACE = new RegExp(String.raw`\b(?:in|at)\s+(${CAPITAL}(?:\s+${CAPITAL})?)\s*\(([A-Z][A-Za-z .]{1,24})\)`, "u");

const INSTITUTION_WORD = /\b(?:university|universität|université|universidad|institute|institut|center|centre|school|college|hospital|department|laboratory|lab)\b/i;

function validPlace(candidate: string): string | null {
  const place = candidate.replace(/[\s,.;:-]+$/g, "").trim().replace(/^(?:[A-Z]{2,}\s+)+(?=\S)/, "");
  return place.length >= 4 && place.length <= 80 && !/[()“”"]/.test(place) && !/^[A-Z]{2,}(?:,|$)/.test(place) && !INSTITUTION_WORD.test(place) && parsePlaces(place)[0]?.kind === "address" ? place : null;
}

function labelledPlace(text: string): string | null {
  const found = LABELLED_PLACE.exec(text);
  const words = (found?.[1] ?? "").split(/\s+/);
  for (let length = words.length; length >= 2; length -= 1) {
    const place = validPlace(words.slice(0, length).join(" "));
    if (place !== null) {
      return place;
    }
  }
  return null;
}

function tailPlace(title: string): string | null {
  const parts = title.split(",").map((part) => part.trim());
  const last = parts.at(-1);
  const before = parts.at(-2);
  if (last === undefined || before === undefined) {
    return null;
  }
  const city = before.split(/\s(?:in|at)\s|\s[-–—@:|]\s/).at(-1) ?? "";
  return validPlace(`${city.trim()}, ${last.replace(/[)\].]+$/, "")}`);
}

const BRACKETED_PLACE = /\(([^()]+,[^()]+)\)\s*$/;

export function placeOf(title: string, text: string): string | null {
  const inTitle = TITLE_PLACE.exec(title);
  const parenthesised = inTitle === null ? null : validPlace(`${inTitle[1] ?? ""}, ${inTitle[2] ?? ""}`);
  const bracketed = BRACKETED_PLACE.exec(title.trim());
  return parenthesised ?? (bracketed === null ? null : validPlace(bracketed[1] ?? "")) ?? tailPlace(title) ?? labelledPlace(text.replace(/\s+/g, " "));
}

const KIND_CUE = /(?:seek(?:s|ing)?|hir(?:e|ing)|recruit(?:ing)?|looking for|invites? applications? for|offer(?:ing)?|opening for|(?:is|are) available)\s(?:ph\.\s?d\.?|[^.!?]){0,90}/gi;

export function kindOf(title: string, text: string): Position | null {
  const fromTitle = positionOf(title);
  if (fromTitle !== null) {
    return fromTitle;
  }
  for (const cue of text.slice(0, 5000).matchAll(KIND_CUE)) {
    const fromCue = positionOf(cue[0]);
    if (fromCue !== null) {
      return fromCue;
    }
  }
  return null;
}

export const EXTRACTED_FIELDS = ["kind", "deadline", "place", "email"] as const;
export type ExtractedField = (typeof EXTRACTED_FIELDS)[number];

export interface Extracted {
  readonly kind: Position | null;
  readonly deadline: string | null;
  readonly place: string | null;
  readonly email: string | null;
  readonly missing: readonly ExtractedField[];
}

export function extractFields(title: string, text: string, postedOn: string | null): Extracted {
  const values = { kind: kindOf(title, text), deadline: deadlineAfter(text, postedOn), place: placeOf(title, text), email: applyEmailOf(text) };
  return { ...values, missing: EXTRACTED_FIELDS.filter((field) => values[field] === null) };
}
