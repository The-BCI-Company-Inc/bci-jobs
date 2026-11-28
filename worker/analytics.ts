import { type Database, integerField, rowList } from "./database.ts";
import { textField } from "../src/core/door.ts";
import { type Visit } from "../src/core/visit.ts";

export async function recordVisit(db: Database, visit: Visit, day: string): Promise<void> {
  await db
    .prepare("INSERT INTO visits (day, kind, country, client, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT (day, kind, country, client) DO UPDATE SET n = n + 1")
    .bind(day, visit.kind, visit.country, visit.client)
    .run();
}

export interface VisitTotals {
  readonly days: number;
  readonly total: number;
  readonly byKind: readonly (readonly [string, number])[];
  readonly byClient: readonly (readonly [string, number])[];
  readonly byCountry: readonly (readonly [string, number])[];
}

export const TOP_COUNTRIES = 8;

async function sumBy(db: Database, column: "kind" | "client" | "country", since: string): Promise<readonly (readonly [string, number])[]> {
  const rows = rowList(await db.prepare(`SELECT ${column} AS label, SUM(n) AS n FROM visits WHERE day >= ? GROUP BY ${column} ORDER BY n DESC, label ASC`).bind(since).all(), `visits by ${column}`);
  return rows.map((row, index) => [textField(row, "label", `visits[${index}]`), integerField(row, "n", `visits[${index}]`)] as const);
}

export async function visitTotals(db: Database, today: string, days: number): Promise<VisitTotals> {
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86400000).toISOString().slice(0, 10);
  const byKind = await sumBy(db, "kind", since);
  const byClient = await sumBy(db, "client", since);
  const byCountry = (await sumBy(db, "country", since)).slice(0, TOP_COUNTRIES);
  return { days, total: byKind.reduce((sum, [, n]) => sum + n, 0), byKind, byClient, byCountry };
}
