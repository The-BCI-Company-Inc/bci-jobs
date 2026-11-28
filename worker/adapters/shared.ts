import { DoorError, asFields, asList, textField, textOrNullField, type Fields } from "../../src/core/door.ts";

export function parseJson(body: string, where: string): unknown {
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed;
  } catch {
    throw new DoorError(where, "the body is not JSON");
  }
}

export function dayOf(value: unknown): string | null {
  const date = typeof value === "number" ? new Date(value) : typeof value === "string" ? new Date(value) : null;
  if (date === null || Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

export function sourceIdOf(fields: Fields, key: string, where: string): string {
  const value = fields[key];
  const text = typeof value === "number" ? String(value) : textField(fields, key, where);
  return text;
}

export function optionalText(fields: Fields, key: string, where: string): string | null {
  const value = fields[key];
  return typeof value === "string" && value.trim() !== "" ? textOrNullField(fields, key, where) : null;
}

export function listAt(raw: unknown, key: string | null, where: string): readonly Fields[] {
  const container = key === null ? raw : asFields(raw, where)[key];
  return asList(container, key === null ? where : `${where}.${key}`).map((item, index) => asFields(item, `${where}[${index}]`));
}

export function joinPlace(parts: readonly (string | null | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === "string" && part.trim() !== "").join(", ");
}
