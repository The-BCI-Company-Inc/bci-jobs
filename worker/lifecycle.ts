import { type CatalogueEntry } from "../src/core/catalogue.ts";
import { admission } from "../src/core/academic.ts";
import { daysBetween } from "../src/core/dates.ts";
import { plainText } from "../src/core/html-door.ts";
import { type Lab } from "../src/core/registry.ts";
import { mentionsNeuro } from "../src/core/relevance.ts";
import { DoorError } from "../src/core/door.ts";
import { type Role } from "../src/core/role.ts";
import { isEvergreen, roleFromPosting, roleId } from "./door.ts";
import { type Posting } from "./adapters/types.ts";
import { type NewEvent } from "./events.ts";
import { MISSES_TO_CLOSE, closingHeld, feedRefused, pastRelease } from "./gate.ts";

export interface StoredRole {
  readonly role: Role;
  readonly misses: number;
  readonly missingSince: string | null;
  readonly changeStamp: string | null;
}

export interface SourceInput {
  readonly organisation: CatalogueEntry;
  readonly now: string;
  readonly stored: readonly StoredRole[];
  readonly takenSlugs: ReadonlySet<string>;
  readonly postings: readonly Posting[];
  readonly labs: readonly Lab[];
}

export type SourceOutcome = "applied" | "held" | "refused";

export interface SourcePlan {
  readonly outcome: SourceOutcome;
  readonly writes: readonly StoredRole[];
  readonly events: readonly NewEvent[];
}

export const MAX_DAYS_LISTED = 90;

function withoutMarkup(text: string): string {
  return plainText(text.replace(/<[^>]*>/g, " "));
}

export function admitted(organisation: CatalogueEntry, posting: Posting, alreadyHeld: boolean, labs: readonly Lab[]): boolean {
  if (organisation.admission === "company") {
    return true;
  }
  if (organisation.admission === "registry") {
    const text = posting.descriptionHtml === null ? "" : withoutMarkup(posting.descriptionHtml);
    return admission(labs, { institution: posting.employer ?? organisation.name, title: withoutMarkup(posting.title), lab: null, text }) !== "none" || (posting.descriptionHtml === null && alreadyHeld);
  }
  return mentionsNeuro(posting.title, posting.descriptionHtml) || (posting.descriptionHtml === null && alreadyHeld);
}

function isOpenRole(stored: StoredRole): boolean {
  return stored.role.closedOn === null;
}

function event(at: string, kind: string, roleId: string | null, detail: NewEvent["detail"]): NewEvent {
  return { at, kind, roleId, detail };
}

export function endedOn(role: Role, today: string): boolean {
  return (role.deadline !== null && role.deadline < today) || daysBetween(role.listedOn, today) > MAX_DAYS_LISTED;
}

function recentOutcome(input: SourceInput, seen: ReadonlyMap<string, Role>, writes: StoredRole[], events: NewEvent[]): SourcePlan {
  const today = input.now.slice(0, 10);
  for (const entry of input.stored) {
    if (isOpenRole(entry) && !seen.has(entry.role.id) && endedOn(entry.role, today)) {
      writes.push({ role: { ...entry.role, closedOn: today, updatedAt: input.now }, misses: entry.misses, missingSince: entry.missingSince, changeStamp: entry.changeStamp });
      events.push(event(input.now, "role.closed", entry.role.id, { organisation: input.organisation.id, reason: "deadline or age" }));
    }
  }
  return { outcome: "applied", writes, events };
}

export function planSource(input: SourceInput): SourcePlan {
  const { organisation, now, stored } = input;
  const events: NewEvent[] = [];
  const byId = new Map(stored.map((entry) => [entry.role.id, entry]));
  const taken = new Set(input.takenSlugs);
  const seen = new Map<string, Role>();
  const stamps = new Map<string, string | null>();
  let refused = 0;
  const known = new Set(stored.map((entry) => entry.role.id));
  const postings = input.postings.filter((posting) => !isEvergreen(posting) && admitted(organisation, posting, known.has(roleId(organisation, posting.sourceId)), input.labs));
  for (const posting of postings) {
    try {
      const existing = byId.get(`${organisation.id}:${organisation.vendor}:${posting.sourceId}`)?.role;
      const role = roleFromPosting(posting, { organisation, now, existing, takenSlugs: taken });
      if (organisation.window === "recent" && endedOn(role, now.slice(0, 10))) {
        continue;
      }
      taken.add(role.slug);
      seen.set(role.id, role);
      stamps.set(role.id, posting.changeStamp);
    } catch (error) {
      if (!(error instanceof DoorError)) {
        throw error;
      }
      refused += 1;
      events.push(event(now, "posting.refused", null, { organisation: organisation.id, source: posting.sourceId, reason: error.message.slice(0, 200) }));
    }
  }
  if (feedRefused(postings.length, refused)) {
    events.push(event(now, "source.refused", null, { organisation: organisation.id, postings: postings.length, refused }));
    return { outcome: "refused", writes: [], events };
  }

  const writes: StoredRole[] = [];
  for (const role of seen.values()) {
    const before = byId.get(role.id);
    writes.push({ role, misses: 0, missingSince: null, changeStamp: stamps.get(role.id) ?? before?.changeStamp ?? null });
    if (before === undefined) {
      events.push(event(now, "role.first-seen", role.id, { organisation: organisation.id }));
    } else if (!isOpenRole(before)) {
      events.push(event(now, "role.reopened", role.id, { organisation: organisation.id }));
    } else if (before.role.updatedAt !== role.updatedAt) {
      events.push(event(now, "role.changed", role.id, { organisation: organisation.id }));
    }
  }

  if (organisation.window === "recent") {
    return recentOutcome(input, seen, writes, events);
  }
  const missing = stored.filter((entry) => isOpenRole(entry) && !seen.has(entry.role.id));
  const openBefore = stored.filter(isOpenRole).length;
  const counted = missing.map((entry): StoredRole => ({ role: entry.role, misses: entry.misses + 1, missingSince: entry.missingSince ?? now, changeStamp: entry.changeStamp }));
  const due = counted.filter((entry) => entry.misses >= MISSES_TO_CLOSE);
  const held = closingHeld(openBefore, due.length);
  const closable = held ? due.filter((entry) => pastRelease(entry.missingSince, now)) : due;
  const closableIds = new Set(closable.map((entry) => entry.role.id));
  if (held && due.length > 0) {
    events.push(event(now, "gate.held", null, { organisation: organisation.id, open: openBefore, closing: due.length, released: closable.length }));
  }
  for (const entry of counted) {
    if (closableIds.has(entry.role.id)) {
      const closed: Role = { ...entry.role, closedOn: now.slice(0, 10), updatedAt: now };
      writes.push({ role: closed, misses: entry.misses, missingSince: entry.missingSince, changeStamp: entry.changeStamp });
      events.push(event(now, "role.closed", entry.role.id, { organisation: organisation.id, misses: entry.misses }));
    } else {
      writes.push(entry);
      events.push(event(now, "role.missed", entry.role.id, { organisation: organisation.id, misses: entry.misses }));
    }
  }
  return { outcome: held && due.length > closable.length ? "held" : "applied", writes, events };
}
