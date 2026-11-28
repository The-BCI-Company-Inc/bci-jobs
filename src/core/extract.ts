const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;

function monthNumber(name: string): number {
  const lower = name.toLowerCase();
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
