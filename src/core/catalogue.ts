import { isSlug } from "./address.ts";
import { DoorError, asFields, asList, dateField, textField, textOrNullField, type Fields } from "./door.ts";
import { MODALITY_LABELS } from "./tags.ts";

export const VENDORS = ["greenhouse", "lever", "personio", "bamboohr", "workable", "breezy", "smartrecruiters", "ashby", "jobbank", "ucrecruit", "jsonld", "workday"] as const;
export const ADMISSIONS = ["company", "keyword", "registry"] as const;
export const WINDOWS = ["full", "recent"] as const;
export const CADENCES = ["frequent", "daily"] as const;
export const KINDS = ["company", "academic"] as const;

export type Vendor = (typeof VENDORS)[number];

export type Admission = (typeof ADMISSIONS)[number];
export type Kind = (typeof KINDS)[number];
export type Window = (typeof WINDOWS)[number];
export type Cadence = (typeof CADENCES)[number];

export interface ModalitySource {
  readonly url: string;
  readonly readOn: string;
}

export interface CatalogueEntry {
  readonly id: string;
  readonly name: string;
  readonly country: string;
  readonly segment: string;
  readonly site: string | null;
  readonly admission: Admission;
  readonly modality: string | null;
  readonly modalitySource: ModalitySource | null;
  readonly kind: Kind;
  readonly window: Window;
  readonly cadence: Cadence;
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

function parseModality(fields: Fields, where: string): { modality: string | null; modalitySource: ModalitySource | null } {
  const modality = textOrNullField(fields, "modality", `${where}.modality`);
  const raw = fields["modalitySource"];
  if (modality === null) {
    if (raw !== undefined && raw !== null) {
      throw new DoorError(`${where}.modalitySource`, "a source without a modality");
    }
    return { modality: null, modalitySource: null };
  }
  if (!MODALITY_LABELS.includes(modality)) {
    throw new DoorError(`${where}.modality`, `expected one of ${MODALITY_LABELS.join(", ")}`);
  }
  if (raw === undefined || raw === null) {
    throw new DoorError(`${where}.modalitySource`, "a modality needs the page it was read from ({ url, readOn })");
  }
  const source = asFields(raw, `${where}.modalitySource`);
  const url = textField(source, "url", `${where}.modalitySource`);
  if (!/^https:\/\/[^\s]+$/.test(url)) {
    throw new DoorError(`${where}.modalitySource.url`, "expected an https address");
  }
  return { modality, modalitySource: { url, readOn: dateField(source, "readOn", `${where}.modalitySource`) } };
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
      ...parseModality(fields, where),
      admission: parseChoice(ADMISSIONS, textOrNullField(fields, "admission", where), "company", `${where}.admission`),
      kind: parseChoice(KINDS, textOrNullField(fields, "kind", where), "company", `${where}.kind`),
      window: parseChoice(WINDOWS, textOrNullField(fields, "window", where), "full", `${where}.window`),
      cadence: parseChoice(CADENCES, textOrNullField(fields, "cadence", where), "frequent", `${where}.cadence`),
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
