import { isSlug } from "./address.ts";
import { DoorError, asFields, asList, textField, textOrNullField } from "./door.ts";
import { MODALITY_LABELS } from "./tags.ts";

export const VENDORS = ["greenhouse", "lever", "personio", "bamboohr", "workable", "breezy", "smartrecruiters", "ashby"] as const;
export const ADMISSIONS = ["company", "keyword"] as const;
export const KINDS = ["company", "academic"] as const;

export type Vendor = (typeof VENDORS)[number];

export type Admission = (typeof ADMISSIONS)[number];
export type Kind = (typeof KINDS)[number];

export interface CatalogueEntry {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  readonly segment: string;
  readonly site: string | null;
  readonly admission: Admission;
  readonly modality: string | null;
  readonly kind: Kind;
  readonly vendor: Vendor;
  readonly token: string;
}

function parseChoice<T extends string>(choices: readonly T[], value: string | null, fallback: T, where: string): T {
  if (value === null) {
    return fallback;
  }
  const found = choices.find((choice) => choice === value);
  if (found === undefined) {
    throw new DoorError(where, `expected one of ${choices.join(", ")}`);
  }
  return found;
}

export function parseDocumentedApis(raw: unknown): readonly Vendor[] {
  const apis = asFields(asFields(raw, "organisations file")["documentedApis"] ?? {}, "organisations file.documentedApis");
  return Object.keys(apis).map((name) => parseVendor(name, "organisations file.documentedApis"));
}

function parseVendor(value: string, where: string): Vendor {
  const vendor = VENDORS.find((candidate) => candidate === value);
  if (vendor === undefined) {
    throw new DoorError(`${where}.vendor`, `expected one of ${VENDORS.join(", ")}`);
  }
  return vendor;
}

function parseModality(value: string | null, where: string): string | null {
  if (value !== null && !MODALITY_LABELS.includes(value)) {
    throw new DoorError(where, `expected one of ${MODALITY_LABELS.join(", ")}`);
  }
  return value;
}

export function parseCatalogue(raw: unknown): readonly CatalogueEntry[] {
  const file = asFields(raw, "organisations file");
  const entries = asList(file["organisations"], "organisations file.organisations").map((item, index): CatalogueEntry => {
    const where = `organisations[${index}]`;
    const fields = asFields(item, where);
    const id = textField(fields, "id", where);
    if (!isSlug(id)) {
      throw new DoorError(`${where}.id`, "expected lower-case words joined by hyphens");
    }
    const token = textField(fields, "token", where);
    if (!/^[A-Za-z0-9._%-]{1,80}$/.test(token)) {
      throw new DoorError(`${where}.token`, "expected letters, digits and . _ % - only, so it cannot name another address");
    }
    const site = textOrNullField(fields, "site", where);
    if (site !== null && !/^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z]{2,}$/.test(site)) {
      throw new DoorError(`${where}.site`, "expected a bare domain like example.com");
    }
    return {
      id,
      name: textField(fields, "name", where),
      site,
      modality: parseModality(textOrNullField(fields, "modality", where), `${where}.modality`),
      admission: parseChoice(ADMISSIONS, textOrNullField(fields, "admission", where), "company", `${where}.admission`),
      kind: parseChoice(KINDS, textOrNullField(fields, "kind", where), "company", `${where}.kind`),
      country: textField(fields, "country", where),
      segment: textField(fields, "segment", where),
      vendor: parseVendor(textField(fields, "vendor", where), where),
      token,
    };
  });
  const seenIds = new Set<string>();
  const seenBoards = new Set<string>();
  for (const entry of entries) {
    const board = `${entry.vendor}/${entry.token.toLowerCase()}`;
    if (seenIds.has(entry.id)) {
      throw new DoorError(`organisation ${entry.id}`, "id appears twice");
    }
    if (seenBoards.has(board)) {
      throw new DoorError(`organisation ${entry.id}`, `board ${board} is already another organisation's, so the same roles would be shown twice`);
    }
    seenIds.add(entry.id);
    seenBoards.add(board);
  }
  return entries;
}
