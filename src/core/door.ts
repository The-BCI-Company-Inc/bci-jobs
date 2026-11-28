export class DoorError extends Error {
  constructor(where: string, problem: string) {
    super(`${where}: ${problem}`);
    this.name = "DoorError";
  }
}

export type Fields = Readonly<Record<string, unknown>>;

export function asFields(value: unknown, where: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DoorError(where, "expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

export function asList(value: unknown, where: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new DoorError(where, "expected a list");
  }
  const items: readonly unknown[] = value;
  return items;
}

export function textField(fields: Fields, key: string, where: string): string {
  const value = fields[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new DoorError(`${where}.${key}`, "expected a non-empty string");
  }
  return value;
}

export function textOrNullField(fields: Fields, key: string, where: string): string | null {
  const value = fields[key];
  if (value === null || value === undefined) {
    return null;
  }
  return textField(fields, key, where);
}

export function flagField(fields: Fields, key: string, where: string): boolean {
  const value = fields[key];
  if (typeof value !== "boolean") {
    throw new DoorError(`${where}.${key}`, "expected true or false");
  }
  return value;
}

export function textListField(fields: Fields, key: string, where: string): readonly string[] {
  return asList(fields[key], `${where}.${key}`).map((item, index) => {
    if (typeof item !== "string" || item.trim() === "") {
      throw new DoorError(`${where}.${key}[${index}]`, "expected a non-empty string");
    }
    return item;
  });
}

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const isoInstant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?Z$/;

export function dateField(fields: Fields, key: string, where: string): string {
  const value = textField(fields, key, where);
  if (!isoDate.test(value) || Number.isNaN(Date.parse(value))) {
    throw new DoorError(`${where}.${key}`, "expected a date like 2026-11-24");
  }
  return value;
}

export function instantField(fields: Fields, key: string, where: string): string {
  const value = textField(fields, key, where);
  if (!isoInstant.test(value) || Number.isNaN(Date.parse(value))) {
    throw new DoorError(`${where}.${key}`, "expected a UTC time like 2026-11-28T06:02:00Z");
  }
  return value;
}

export function dateOrNullField(fields: Fields, key: string, where: string): string | null {
  const value = fields[key];
  if (value === null || value === undefined) {
    return null;
  }
  return dateField(fields, key, where);
}
