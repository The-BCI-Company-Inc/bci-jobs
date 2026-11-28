import { DoorError, asFields, asList, textField } from "./door.ts";
import { dateAt } from "./extract.ts";

export interface SearchConfig {
  readonly url: string;
  readonly numResults: number;
  readonly lookbackDays: number;
  readonly queries: readonly string[];
  readonly refused: readonly string[];
}

function textListOf(value: unknown, where: string): readonly string[] {
  return asList(value, where).map((entry, index) => {
    if (typeof entry !== "string" || entry.trim() === "") {
      throw new DoorError(`${where}[${index}]`, "expected a non-empty text");
    }
    return entry;
  });
}

function countOf(fields: Readonly<Record<string, unknown>>, key: string): number {
  const value = fields[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 100) {
    throw new DoorError(`search file.${key}`, "expected a whole number from 1 to 100");
  }
  return value;
}

export function parseSearchConfig(raw: unknown): SearchConfig {
  const fields = asFields(raw, "search file");
  const url = textField(fields, "url", "search file");
  if (!/^https:\/\/[^\s/]+\/\S*$/.test(url)) {
    throw new DoorError("search file.url", "expected an https address");
  }
  return { url, numResults: countOf(fields, "numResults"), lookbackDays: countOf(fields, "lookbackDays"), queries: textListOf(fields["queries"], "search file.queries"), refused: textListOf(fields["refused"], "search file.refused") };
}

export interface Hit {
  readonly url: string;
  readonly title: string;
  readonly day: string | null;
}

export function parseHits(raw: unknown): readonly Hit[] {
  const response = asFields(raw, "search response");
  return asList(response["results"], "search response.results").flatMap((entry, index): Hit[] => {
    const where = `search response.results[${index}]`;
    const fields = asFields(entry, where);
    const published = fields["publishedDate"];
    return [{ url: textField(fields, "url", where), title: typeof fields["title"] === "string" ? fields["title"] : "", day: typeof published === "string" ? dateAt(published) : null }];
  });
}

export function hostOfHit(url: string): string {
  return (/^https:\/\/([^\s/@?#:]+)/i.exec(url)?.[1] ?? "").toLowerCase();
}

export function worthReading(hit: Hit, refused: readonly string[]): boolean {
  const host = hostOfHit(hit.url);
  return host !== "" && !/\.(?:pdf|docx?|pptx?)(?:[?#].*)?$/i.test(hit.url) && !refused.some((domain) => host === domain || host.endsWith(`.${domain}`));
}
