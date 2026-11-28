import { isSlug, slugify } from "../src/core/address.ts";
import { type CatalogueEntry } from "../src/core/catalogue.ts";
import { DoorError } from "../src/core/door.ts";
import { plainText, toBlocks } from "../src/core/html-door.ts";
import { positionOf } from "../src/core/academic.ts";
import { daysBetween } from "../src/core/dates.ts";
import { NOT_STATED, type Role } from "../src/core/role.ts";
import { tagTitle } from "../src/core/tags.ts";
import { vendorApplyDomains } from "./adapters/vendor-hosts.ts";
import { type Posting } from "./adapters/types.ts";

export const MAX_TITLE_CHARACTERS = 200;
export const MAX_PLACE_CHARACTERS = 120;
export const MAX_SLUG_CHARACTERS = 80;
export const MAX_DEADLINE_DAYS = 400;

const EVERGREEN_TITLE = /\b(talent (pool|community|network)|general application|future opportunities|join our|don.?t see your role)\b/i;
const SOURCE_ID_SHAPE = /^[A-Za-z0-9._-]{1,80}$/;
const EMAIL_SHAPE = /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/g;
const PHONE_SHAPE = /\+?\d[\d\s().-]{7,}\d/g;

export interface Sight {
  readonly organisation: CatalogueEntry;
  readonly now: string;
  readonly existing: Role | undefined;
  readonly takenSlugs: ReadonlySet<string>;
}

function withoutTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, " ");
}

function cleanTitle(raw: string, where: string): string {
  const text = plainText(withoutTags(raw)).trim();
  if (text === "") {
    throw new DoorError(where, "the title is empty once markup is removed");
  }
  return text.length > MAX_TITLE_CHARACTERS ? `${text.slice(0, MAX_TITLE_CHARACTERS - 1).trimEnd()}…` : text;
}

function cleanEmployer(raw: string | null, fallback: string): string {
  const text = raw === null ? "" : plainText(withoutTags(raw)).replace(/\s+/g, " ").trim();
  return text === "" ? fallback : text.slice(0, MAX_TITLE_CHARACTERS);
}

function cleanPlace(raw: string): readonly string[] {
  const text = plainText(withoutTags(raw)).replace(EMAIL_SHAPE, "").replace(PHONE_SHAPE, "").replace(/\s+/g, " ").replace(/^[\s,;]+|[\s,;]+$/g, "");
  return text === "" ? [] : [text.slice(0, MAX_PLACE_CHARACTERS)];
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function checkedApplyUrl(raw: string, organisation: CatalogueEntry, where: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new DoorError(where, "the apply address is not an address");
  }
  if (url.protocol !== "https:") {
    throw new DoorError(where, "the apply address must be https");
  }
  if (url.username !== "" || url.password !== "") {
    throw new DoorError(where, "the apply address carries a login");
  }
  const domains = [...vendorApplyDomains(organisation.vendor), ...(organisation.site === null ? [] : [organisation.site])];
  const host = url.hostname.toLowerCase();
  if (!domains.some((domain) => hostMatches(host, domain))) {
    throw new DoorError(where, `the apply address host ${host} is neither ${organisation.vendor} nor ${organisation.site ?? "the organisation's site"}`);
  }
  return url.href;
}

export function isEvergreen(posting: Posting): boolean {
  return EVERGREEN_TITLE.test(plainText(withoutTags(posting.title)));
}

export function roleId(organisation: CatalogueEntry, sourceId: string): string {
  return `${organisation.id}:${organisation.vendor}:${sourceId}`;
}

function newSlug(organisation: CatalogueEntry, title: string, sourceId: string, taken: ReadonlySet<string>): string {
  const base = slugify(`${organisation.id} ${title}`).slice(0, MAX_SLUG_CHARACTERS).replace(/-+$/, "");
  const candidate = base === "" ? slugify(`${organisation.id}-${sourceId}`) : base;
  const chosen = taken.has(candidate) ? `${candidate}-${slugify(sourceId)}` : candidate;
  if (!isSlug(chosen) || taken.has(chosen)) {
    throw new DoorError(`posting ${sourceId}`, `no free address could be made from "${title}"`);
  }
  return chosen;
}

function shown(role: Pick<Role, "title" | "employer" | "places" | "remote" | "applyUrl" | "description" | "pay" | "deadline">): string {
  return JSON.stringify([role.title, role.employer, role.places, role.remote, role.applyUrl, role.description, role.pay, role.deadline]);
}

export function roleFromPosting(posting: Posting, sight: Sight): Role {
  const { organisation, now, existing } = sight;
  const where = `${organisation.id} posting ${posting.sourceId}`;
  if (!SOURCE_ID_SHAPE.test(posting.sourceId)) {
    throw new DoorError(where, "the vendor's id has an unexpected shape");
  }
  const title = cleanTitle(posting.title, `${where}.title`);
  const places = cleanPlace(posting.place);
  const applyUrl = checkedApplyUrl(posting.applyUrl, organisation, `${where}.applyUrl`);
  const description = posting.descriptionHtml === null ? (existing?.description ?? []) : toBlocks(posting.descriptionHtml);
  const tags = tagTitle(title);
  const modality = tags.modality !== NOT_STATED ? { label: tags.modality, basis: "title" as const } : organisation.modality !== null ? { label: organisation.modality, basis: "organisation" as const } : { label: NOT_STATED, basis: "none" as const };
  const today = now.slice(0, 10);
  const posted = posting.postedOn === null || posting.postedOn > today ? null : posting.postedOn;
  const candidate: Omit<Role, "updatedAt"> = {
    id: roleId(organisation, posting.sourceId),
    slug: existing?.slug ?? newSlug(organisation, title, posting.sourceId, sight.takenSlugs),
    title,
    employer: cleanEmployer(posting.employer, organisation.name),
    lab: existing?.lab ?? null,
    places,
    remote: posting.remote,
    fn: tags.fn,
    level: tags.level,
    pay: posting.pay === null ? null : (plainText(withoutTags(posting.pay)).trim().slice(0, 120) || null),
    modality: modality.label,
    modalityBasis: modality.basis,
    listedOn: posted ?? existing?.listedOn ?? today,
    confirmedOpenAt: now,
    closedOn: null,
    foundAt: existing?.foundAt ?? now,
    applyUrl,
    description,
    drawn: false,
    kind: organisation.kind,
    position: organisation.kind === "academic" ? positionOf(title) : null,
    deadline: posting.deadline !== null && daysBetween(now.slice(0, 10), posting.deadline) > MAX_DEADLINE_DAYS ? null : posting.deadline,
  };
  const unchanged = existing !== undefined && shown(existing) === shown(candidate) && existing.closedOn === null;
  return { ...candidate, updatedAt: unchanged ? existing.updatedAt : now };
}
