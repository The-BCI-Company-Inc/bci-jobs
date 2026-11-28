import { daysBetween } from "./dates.ts";
import { institutionTokens } from "./registry.ts";
import { isOpen, type Block, type Role } from "./role.ts";

export type MergeReason = "address" | "reference" | "title";

export const MERGE_WINDOW_DAYS = 21;
export const MERGE_TITLE_SHARE = 0.7;
export const MERGE_TITLE_WORDS = 3;

const TRACKING_PARAMETER = /^(utm_.*|fbclid|gclid|mc_.*|ref|source|src|trk|campaign|cid)$/i;
const SUBDOMAIN_PREFIX = /^(www|en|nl|de|fr)\./;
const ADDRESS_SHAPE = /^https?:\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?/i;
const TITLE_STOP_WORDS = new Set(["a", "an", "the", "in", "of", "for", "and", "at", "to", "with", "on", "or", "position", "positions", "open", "available", "applications", "call", "vacancy", "job", "new", "from", "as", "our", "we", "are", "is"]);

export function normalAddress(address: string): string | null {
  const found = ADDRESS_SHAPE.exec(address);
  if (found === null) {
    return null;
  }
  const host = (found[1] ?? "").toLowerCase().replace(SUBDOMAIN_PREFIX, "");
  const path = (found[2] ?? "").replace(/\/+$/, "").toLowerCase();
  const query = (found[3] ?? "")
    .split("&")
    .filter((pair) => pair !== "" && !TRACKING_PARAMETER.test(pair.split("=")[0] ?? ""))
    .sort()
    .join("&");
  return `${host}${path}${query === "" ? "" : `?${query}`}`;
}

export function referenceOf(role: Role): string {
  return role.id.split(":")[2] ?? "";
}

function isReference(token: string): boolean {
  return /\d/.test(token) && /^[A-Za-z0-9._-]{5,}$/.test(token);
}

function blockText(block: Block): string {
  return block.kind === "list" ? block.items.join(" ") : block.text;
}

function textOf(role: Role): string {
  return `${role.applyUrl} ${role.description.map(blockText).join(" ")}`;
}

function mentions(text: string, reference: string): boolean {
  const escaped = reference.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}($|[^A-Za-z0-9])`).test(text);
}

export function institutionsAgree(left: string, right: string): boolean {
  const a = institutionTokens(left);
  const b = institutionTokens(right);
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  return smaller.size > 0 && [...smaller].every((token) => larger.has(token));
}

function stem(word: string): string {
  if (word.startsWith("postdoc")) {
    return "postdoc";
  }
  return word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

export function titleWords(title: string): ReadonlySet<string> {
  const words = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "" && !TITLE_STOP_WORDS.has(word))
    .map(stem);
  return new Set(words);
}

function titlesAgree(left: string, right: string): boolean {
  const a = titleWords(left);
  const b = titleWords(right);
  const shared = [...a].filter((word) => b.has(word)).length;
  const union = new Set([...a, ...b]).size;
  return shared >= MERGE_TITLE_WORDS && shared / union >= MERGE_TITLE_SHARE;
}

export function sameOpening(left: Role, right: Role): MergeReason | null {
  if (left.kind !== "academic" || right.kind !== "academic" || left.id === right.id) {
    return null;
  }
  const addressA = normalAddress(left.applyUrl);
  if (addressA !== null && addressA === normalAddress(right.applyUrl)) {
    return "address";
  }
  if (!institutionsAgree(left.employer, right.employer)) {
    return null;
  }
  for (const [one, other] of [[left, right], [right, left]] as const) {
    const reference = referenceOf(one);
    if (isReference(reference) && mentions(textOf(other), reference)) {
      return "reference";
    }
  }
  if (left.position !== null && right.position !== null && left.position !== right.position) {
    return null;
  }
  if (left.lab !== null && right.lab !== null && left.lab !== right.lab) {
    return null;
  }
  if (Math.abs(daysBetween(left.listedOn, right.listedOn)) > MERGE_WINDOW_DAYS) {
    return null;
  }
  return titlesAgree(left.title, right.title) ? "title" : null;
}

export interface Hidden {
  readonly hidden: Role;
  readonly into: string;
  readonly reason: MergeReason;
}

export interface Merged {
  readonly roles: readonly Role[];
  readonly hidden: readonly Hidden[];
}

function earliest(left: Role, right: Role): number {
  return left.listedOn.localeCompare(right.listedOn) || (left.foundAt ?? "").localeCompare(right.foundAt ?? "") || left.id.localeCompare(right.id);
}

function earlierDay(left: string | null, right: string | null): string | null {
  return left === null ? right : right === null ? left : left < right ? left : right;
}

export function mergeRoles(roles: readonly Role[], rankOf: (role: Role) => number): Merged {
  const open = roles.filter((role) => role.kind === "academic" && isOpen(role));
  const parent = new Map(open.map((role) => [role.id, role.id]));
  const find = (id: string): string => {
    const up = parent.get(id) ?? id;
    return up === id ? id : find(up);
  };
  const reasons = new Map<string, MergeReason>();
  for (const [index, left] of open.entries()) {
    for (const right of open.slice(index + 1)) {
      const reason = sameOpening(left, right);
      if (reason !== null) {
        const a = find(left.id);
        const b = find(right.id);
        if (a !== b) {
          parent.set(b, a);
        }
        reasons.set(left.id, reasons.get(left.id) ?? reason);
        reasons.set(right.id, reasons.get(right.id) ?? reason);
      }
    }
  }
  const groups = new Map<string, Role[]>();
  for (const role of open) {
    groups.set(find(role.id), [...(groups.get(find(role.id)) ?? []), role]);
  }
  const replaced = new Map<string, Role>();
  const hidden: Hidden[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      continue;
    }
    const ordered = [...group].sort(earliest);
    const first = ordered[0];
    const best = [...group].sort((a, b) => rankOf(a) - rankOf(b) || earliest(a, b))[0];
    if (first === undefined || best === undefined) {
      continue;
    }
    const deadline = group.reduce<string | null>((soonest, role) => earlierDay(soonest, role.deadline), null);
    replaced.set(first.id, {
      ...first,
      applyUrl: best.applyUrl,
      description: best.description.length > 0 ? best.description : first.description,
      deadline,
      confirmedOpenAt: group.reduce((latest, role) => (role.confirmedOpenAt > latest ? role.confirmedOpenAt : latest), first.confirmedOpenAt),
    });
    for (const other of ordered.slice(1)) {
      const reason = reasons.get(other.id) ?? "title";
      hidden.push({ hidden: other, into: first.id, reason });
    }
  }
  const hiddenIds = new Set(hidden.map((entry) => entry.hidden.id));
  return { roles: roles.filter((role) => !hiddenIds.has(role.id)).map((role) => replaced.get(role.id) ?? role), hidden };
}
