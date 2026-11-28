import { slugify } from "./address.ts";
import { daysBetween, formatShortDate } from "./dates.ts";
import { escapeHtml } from "./markup.ts";
import { parsePlaces } from "./places.ts";
import { NOT_STATED, isOpen, type Role } from "./role.ts";
import { SITE_NAME } from "./site.ts";

export type SliceKind = "modality" | "place" | "employer";

export const SLICE_KINDS: readonly SliceKind[] = ["modality", "place", "employer"];
export const MIN_SLICE_ROLES = 5;
export const MAX_SLICES_PER_KIND = 5;
const MAX_DESCRIPTION = 200;

export interface Slice {
  readonly kind: SliceKind;
  readonly slug: string;
  readonly label: string;
  readonly heading: string;
  readonly path: string;
  readonly listQuery: string;
  readonly roles: readonly Role[];
  readonly lastmod: string;
}

const slicePathShape = /^\/jobs\/(modality|place|employer)\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;

export function isSliceAddress(path: string): boolean {
  return slicePathShape.test(path);
}

export function sliceAddress(kind: SliceKind, slug: string): string {
  return `/jobs/${kind}/${slug}/`;
}

function headingOf(kind: SliceKind, label: string, count: number): string {
  switch (kind) {
    case "modality":
      return `${label} brain computer interface jobs (${count} open)`;
    case "place":
      return `Brain computer interface jobs in ${label} (${count} open)`;
    case "employer":
      return `${label} jobs (${count} open)`;
  }
}

function queryOf(kind: SliceKind, label: string, key: string): string {
  switch (kind) {
    case "modality":
      return `?f=${encodeURIComponent(`mod:${key}`)}`;
    case "employer":
      return `?f=${encodeURIComponent(`emp:${key}`)}`;
    case "place":
      return `?q=${encodeURIComponent(label.split(",")[0] ?? label)}`;
  }
}

function placeLabels(role: Role): string[] {
  const labels: string[] = [];
  for (const place of role.places.flatMap((entry) => parsePlaces(entry))) {
    if (place.kind === "address" && place.address.locality !== null) {
      const label = `${place.address.locality}, ${place.address.region ?? place.address.country.name}`;
      if (!labels.includes(label)) {
        labels.push(label);
      }
    }
  }
  return labels;
}

function groupBy(roles: readonly Role[], keysOf: (role: Role) => readonly string[]): Map<string, Role[]> {
  const groups = new Map<string, Role[]>();
  for (const role of roles) {
    for (const key of keysOf(role)) {
      groups.set(key, [...(groups.get(key) ?? []), role]);
    }
  }
  return groups;
}

function top(kind: SliceKind, groups: Map<string, Role[]>): Slice[] {
  return [...groups]
    .filter(([, members]) => members.length >= MIN_SLICE_ROLES)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, MAX_SLICES_PER_KIND)
    .map(([label, members]) => ({
      kind,
      slug: slugify(label),
      label,
      heading: headingOf(kind, label, members.length),
      path: sliceAddress(kind, slugify(label)),
      listQuery: queryOf(kind, label, label),
      roles: members,
      lastmod: members.map((role) => role.updatedAt).sort().at(-1) ?? "",
    }));
}

export function slicesOf(allRoles: readonly Role[]): Slice[] {
  const roles = allRoles.filter((role) => isOpen(role) && !role.drawn);
  return [
    ...top("modality", groupBy(roles, (role) => (role.modality === NOT_STATED ? [] : [role.modality]))),
    ...top("place", groupBy(roles, placeLabels)),
    ...top("employer", groupBy(roles, (role) => [role.employer])),
  ].filter((slice) => slice.slug !== "");
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

function counted(roles: readonly Role[], keyOf: (role: Role) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const role of roles) {
    counts.set(keyOf(role), (counts.get(keyOf(role)) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function sliceIntro(slice: Slice, asOfDate: string): string {
  const roles = slice.roles;
  const employers = counted(roles, (role) => role.employer);
  const newest = roles.map((role) => role.listedOn).sort().at(-1) ?? asOfDate;
  const age = median(roles.map((role) => Math.max(0, daysBetween(role.listedOn, asOfDate))));
  const where = slice.kind === "modality" ? ` in ${slice.label} brain computer interfaces` : slice.kind === "place" ? ` in ${slice.label}` : ` at ${slice.label}`;
  const first = `${plural(roles.length, "open role", "open roles")}${where}`;
  const parts: string[] = [];
  if (slice.kind === "employer") {
    const functions = counted(roles, (role) => role.fn);
    const places = new Set(roles.flatMap((role) => role.places));
    parts.push(`${first}, across ${plural(functions.length, "function", "functions")} and ${plural(places.size, "place", "places")}.`);
    const lead = functions[0];
    if (lead !== undefined) {
      parts.push(`Most are ${lead[0]} roles (${lead[1]}).`);
    }
  } else {
    parts.push(`${first}, at ${plural(employers.length, "employer", "employers")}.`);
    const [lead, second] = employers;
    if (lead !== undefined) {
      parts.push(second === undefined ? `All are at ${lead[0]}.` : `${lead[0]} has the most (${lead[1]}), then ${second[0]} (${second[1]}).`);
    }
  }
  parts.push(`The newest was listed ${formatShortDate(newest)}; the median role was listed ${plural(age, "day", "days")} ago.`);
  return parts.join(" ");
}

export function sliceDescription(slice: Slice, asOfDate: string): string {
  const intro = sliceIntro(slice, asOfDate);
  let end = intro.length;
  while (end > 0 && escapeHtml(end === intro.length ? intro : `${intro.slice(0, end)}…`).length > MAX_DESCRIPTION) {
    end = intro.lastIndexOf(" ", end - 1);
  }
  return end === intro.length ? intro : `${intro.slice(0, end)}…`;
}

export function sliceTitle(slice: Slice): string {
  return `${slice.heading} | ${SITE_NAME}`;
}
