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
import { type ListedRole, type Role, type RoleDescription } from "./role.ts";

function parseDescription(fields: Fields, where: string): RoleDescription | null {
  const value = fields["description"];
  if (value === null || value === undefined) {
    return null;
  }
  const description = asFields(value, `${where}.description`);
  return { text: textField(description, "text", `${where}.description`), drawn: flagField(description, "drawn", `${where}.description`) };
}

function parseApplyUrl(fields: Fields, where: string): string {
  const url = textField(fields, "applyUrl", where);
  if (!/^https:\/\/[^\s/]+\/\S*$/.test(url)) {
    throw new DoorError(`${where}.applyUrl`, "expected an https address with a path");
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

export function parseRole(raw: unknown, where: string): Role {
  const fields = asFields(raw, where);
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
    listedOn: dateField(fields, "listedOn", where),
    confirmedOpenAt: instantField(fields, "confirmedOpenAt", where),
    updatedAt: instantField(fields, "updatedAt", where),
    closedOn: dateOrNullField(fields, "closedOn", where),
    foundAt: textOrNullField(fields, "foundAt", where),
    applyUrl: parseApplyUrl(fields, where),
    description: parseDescription(fields, where),
    drawn: flagField(fields, "drawn", where),
  };
}

export function parseRoleFile(raw: unknown): readonly Role[] {
  const file = asFields(raw, "roles file");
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
  }
  return roles;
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
