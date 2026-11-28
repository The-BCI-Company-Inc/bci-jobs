import { formatShortDate } from "./dates.ts";
import { placeText } from "./places.ts";
import { LIST_DESCRIPTION, LIST_TITLE, SITE_NAME } from "./site.ts";
import { NOT_STATED, isOpen, listedRole, type Role } from "./role.ts";

export interface PageMeta {
  readonly title: string;
  readonly description: string;
  readonly imageAlt: string;
}

export const LIST_META: PageMeta = {
  title: `${LIST_TITLE} | ${SITE_NAME}`,
  description: LIST_DESCRIPTION,
  imageAlt: `${LIST_TITLE} in black type on a white background, with ${SITE_NAME} below.`,
};

export const JOINED_META: PageMeta = {
  title: `You're on the list | ${SITE_NAME}`,
  description: "The weekly email of new brain computer interface roles starts on Monday.",
  imageAlt: LIST_META.imageAlt,
};

export const MAIL_META: PageMeta = {
  title: `Weekly email | ${SITE_NAME}`,
  description: "Confirm or stop the weekly email of new brain computer interface roles.",
  imageAlt: LIST_META.imageAlt,
};

export const POST_META: PageMeta = {
  title: `Post an academic role | ${SITE_NAME}`,
  description: "A lab posts one academic brain computer interface role with a university email address.",
  imageAlt: LIST_META.imageAlt,
};

export const NOT_FOUND_META: PageMeta = {
  title: `Page not found | ${SITE_NAME}`,
  description: "There is no page at this address. The list of open roles is on the home page.",
  imageAlt: LIST_META.imageAlt,
};

export function roleMeta(role: Role): PageMeta {
  const where = placeText(listedRole(role));
  const open = isOpen(role);
  const lead = open
    ? `${role.employer}, ${where}. Listed ${formatShortDate(role.listedOn)}.`
    : `${role.employer}, ${where}. No longer open: closed ${formatShortDate(role.closedOn ?? role.listedOn)}.`;
  const named = role.title.toLowerCase().includes(role.employer.toLowerCase()) ? role.title : `${role.title} at ${role.employer}`;
  return {
    title: `${named} | ${SITE_NAME}`,
    description: lead,
    imageAlt: `${named}, ${where}, in black type on a white background, with ${SITE_NAME} below.`,
  };
}

function newestFirst(roles: readonly Role[]): Role[] {
  return [...roles].sort((a, b) => (a.listedOn < b.listedOn ? 1 : a.listedOn > b.listedOn ? -1 : 0));
}

export function similarRoles(role: Role, roles: readonly Role[], limit: number): Role[] {
  const candidates = roles.filter((other) => other.id !== role.id && isOpen(other));
  const sameModality = role.modality === NOT_STATED ? [] : newestFirst(candidates.filter((other) => other.modality === role.modality));
  const sameFunction = newestFirst(candidates.filter((other) => other.fn === role.fn && !sameModality.includes(other)));
  return [...sameModality, ...sameFunction].slice(0, limit);
}

export interface RoleFact {
  readonly label: string;
  readonly value: string;
}

export function roleFacts(role: Role): readonly RoleFact[] {
  const facts: RoleFact[] = [];
  if (role.position !== null) {
    facts.push({ label: "Position", value: role.position });
  }
  if (role.deadline !== null) {
    facts.push({ label: "Apply by", value: role.deadline });
  }
  if (role.level !== NOT_STATED && role.level !== role.position) {
    facts.push({ label: "Level", value: role.level });
  }
  if (role.pay !== null) {
    facts.push({ label: "Pay", value: role.pay });
  }
  if (role.fn !== NOT_STATED) {
    facts.push({ label: "Function", value: role.fn });
  }
  return facts;
}
