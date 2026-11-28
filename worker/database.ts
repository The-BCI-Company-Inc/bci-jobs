import { DoorError, asFields, asList, type Fields } from "../src/core/door.ts";

export type Bound = string | number | null;

export interface Statement {
  bind(...values: readonly Bound[]): Statement;
  run(): Promise<unknown>;
  first(): Promise<unknown>;
  all(): Promise<{ readonly results: readonly unknown[] }>;
}

export interface Database {
  prepare(sql: string): Statement;
  batch(statements: readonly Statement[]): Promise<unknown>;
}

export function isDatabase(value: unknown): value is Database {
  return typeof value === "object" && value !== null && "prepare" in value && typeof value.prepare === "function" && "batch" in value && typeof value.batch === "function";
}

export function rowFields(row: unknown, where: string): Fields {
  return asFields(row, where);
}

export function rowList(rows: { readonly results: readonly unknown[] }, where: string): readonly Fields[] {
  return asList(rows.results, where).map((row, index) => asFields(row, `${where}[${index}]`));
}

export function integerField(fields: Fields, key: string, where: string): number {
  const value = fields[key];
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new DoorError(`${where}.${key}`, "expected a whole number");
  }
  return value;
}

export function changesOf(result: unknown): number {
  const meta = asFields(asFields(result, "result")["meta"], "result.meta");
  return integerField(meta, "changes", "result.meta");
}
