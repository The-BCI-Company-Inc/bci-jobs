import { isSlug } from "./address.ts";
import {
  DoorError,
  asFields,
  asList,
  dateField,
  dateOrNullField,
  flagField,
  instantField,
  textField,
  textListField,
  textOrNullField,
  type Fields,
} from "./door.ts";
import { type Organisation, type RoleDocument, type TextBasis } from "./organisation.ts";
import { NOT_STATED, POSITIONS, isPosition, type Block, type ListedRole, type ModalityBasis, type Position, type Role, type RoleKind } from "./role.ts";

export const MAX_BLOCKS = 400;

function parseBlock(raw: unknown, where: string): Block {
  const fields = asFields(raw, where);
  const kind = textField(fields, "kind", where);
  if (kind === "heading" || kind === "paragraph") {
    return { kind, text: textField(fields, "text", where) };
  }
  if (kind === "list") {
    const items = textListField(fields, "items", where);
    if (items.length === 0) {
      throw new DoorError(`${where}.items`, "a list needs at least one item");
    }
    return { kind, items };
  }
  throw new DoorError(`${where}.kind`, 'expected "heading", "paragraph" or "list"');
}

function parseDescription(fields: Fields, where: string): readonly Block[] {
  const value = fields["description"];
  if (value === null || value === undefined) {
    return [];
  }
  const blocks = asList(value, `${where}.description`);
  if (blocks.length > MAX_BLOCKS) {
    throw new DoorError(`${where}.description`, `${blocks.length} blocks; at most ${MAX_BLOCKS}`);
  }
  return blocks.map((block, index) => parseBlock(block, `${where}.description[${index}]`));
}

function parseApplyUrl(fields: Fields, where: string): string {
  const url = textField(fields, "applyUrl", where);
  if (!/^https:\/\/[^\s/]+\/\S*$/.test(url) && !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) {
    throw new DoorError(`${where}.applyUrl`, "expected an https address with a path, or an email link");
  }
  return url;
}

function parseSlug(fields: Fields, where: string): string {
  const slug = textField(fields, "slug", where);
  if (!isSlug(slug)) {
    throw new DoorError(`${where}.slug`, "expected lower-case words joined by hyphens");
  }
  return slug;
}

function parseModalityBasis(fields: Fields, where: string): ModalityBasis {
  const value = textOrNullField(fields, "modalityBasis", where);
  if (value === null) {
    return textField(fields, "modality", where) === NOT_STATED ? "none" : "title";
  }
  if (value === "title" || value === "organisation" || value === "none") {
    return value;
  }
  throw new DoorError(`${where}.modalityBasis`, 'expected "title", "organisation" or "none"');
}

function parseKind(fields: Fields, where: string): RoleKind {
  const value = textOrNullField(fields, "kind", where) ?? "company";
  if (value === "company" || value === "academic") {
    return value;
  }
  throw new DoorError(`${where}.kind`, 'expected "company" or "academic"');
}

function parsePosition(fields: Fields, kind: RoleKind, where: string): Position | null {
  const value = textOrNullField(fields, "position", where);
  if (value === null) {
    return null;
  }
  if (kind !== "academic") {
    throw new DoorError(`${where}.position`, "only an academic role has a position");
  }
  if (!isPosition(value)) {
    throw new DoorError(`${where}.position`, `expected one of ${POSITIONS.join(", ")}`);
  }
  return value;
}

export function parseRole(raw: unknown, where: string): Role {
  const fields = asFields(raw, where);
  const kind = parseKind(fields, where);
  return {
    id: textField(fields, "id", where),
    slug: parseSlug(fields, where),
    title: textField(fields, "title", where),
    employer: textField(fields, "employer", where),
    lab: textOrNullField(fields, "lab", where),
    places: textListField(fields, "places", where),
    remote: flagField(fields, "remote", where),
    fn: textField(fields, "fn", where),
    level: textField(fields, "level", where),
    pay: textOrNullField(fields, "pay", where),
    modality: textField(fields, "modality", where),
    modalityBasis: parseModalityBasis(fields, where),
    listedOn: dateField(fields, "listedOn", where),
    confirmedOpenAt: instantField(fields, "confirmedOpenAt", where),
    updatedAt: instantField(fields, "updatedAt", where),
    closedOn: dateOrNullField(fields, "closedOn", where),
    foundAt: textOrNullField(fields, "foundAt", where),
    applyUrl: parseApplyUrl(fields, where),
    description: parseDescription(fields, where),
    drawn: flagField(fields, "drawn", where),
    kind,
    position: parsePosition(fields, kind, where),
    deadline: dateOrNullField(fields, "deadline", where),
  };
}

function parseTextBasis(fields: Fields, where: string): TextBasis {
  const value = textField(fields, "textBasis", where);
  if (value === "none" || value === "public" || value === "consent") {
    return value;
  }
  throw new DoorError(`${where}.textBasis`, 'expected "none", "public" or "consent"');
}

function parseOrganisation(raw: unknown, where: string): Organisation {
  const fields = asFields(raw, where);
  const id = textField(fields, "id", where);
  if (!isSlug(id)) {
    throw new DoorError(`${where}.id`, "expected lower-case words joined by hyphens");
  }
  return { id, name: textField(fields, "name", where), textBasis: parseTextBasis(fields, where) };
}

export function parseRoleDocument(raw: unknown): RoleDocument {
  const file = asFields(raw, "roles file");
  const organisations = asList(file["organisations"], "roles file.organisations").map((item, index) => parseOrganisation(item, `organisations[${index}]`));
  const roles = asList(file["roles"], "roles file.roles").map((item, index) => parseRole(item, `roles[${index}]`));
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  for (const role of roles) {
    if (seenIds.has(role.id)) {
      throw new DoorError(`role ${role.id}`, "id appears twice");
    }
    if (seenSlugs.has(role.slug)) {
      throw new DoorError(`role ${role.id}`, `slug "${role.slug}" appears twice, so two roles would share an address`);
    }
    seenIds.add(role.id);
    seenSlugs.add(role.slug);
    const organisation = organisations.find((candidate) => candidate.name === role.employer);
    if (organisation === undefined) {
      throw new DoorError(`role ${role.id}`, `employer "${role.employer}" is not in organisations, so its text basis is unknown`);
    }
    if (organisation.textBasis === "none" && role.description.length > 0) {
      throw new DoorError(`role ${role.id}`, `organisation "${organisation.id}" has text basis none, so its roles may not carry a description`);
    }
  }
  return { about: textField(file, "about", "roles file"), organisations, roles };
}

export function parseRoleFile(raw: unknown): readonly Role[] {
  return parseRoleDocument(raw).roles;
}

export function parseListedRoles(raw: unknown): readonly ListedRole[] {
  return asList(raw, "role list").map((item, index) => {
    const where = `list[${index}]`;
    const fields = asFields(item, where);
    return {
      id: textField(fields, "id", where),
      slug: parseSlug(fields, where),
      title: textField(fields, "title", where),
      employer: textField(fields, "employer", where),
      lab: textOrNullField(fields, "lab", where),
      places: textListField(fields, "places", where),
      remote: flagField(fields, "remote", where),
      fn: textField(fields, "fn", where),
      level: textField(fields, "level", where),
      modality: textField(fields, "modality", where),
      listedOn: dateField(fields, "listedOn", where),
    };
  });
}
