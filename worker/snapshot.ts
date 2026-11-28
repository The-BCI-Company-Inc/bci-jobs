import { slugify } from "../src/core/address.ts";
import { type CatalogueEntry } from "../src/core/catalogue.ts";
import { documentJson, type Organisation, type RoleDocument } from "../src/core/organisation.ts";
import { parseRoleDocument } from "../src/core/parse.ts";
import { isOpen, type Role } from "../src/core/role.ts";
import { type Database } from "./database.ts";
import { recordEvent } from "./events.ts";
import { publishHeld } from "./gate.ts";
import { type ObjectStore } from "./object-store.ts";
import { movePointer, readPointer } from "./pointer.ts";
import { readAllRoles } from "./store.ts";

export const KEEP_CLOSED_DAYS = 60;
export const ABOUT = "Open roles collected from the public job boards of neurotechnology organisations by bci.jobs, an open job index.";
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

export function snapshotKey(at: string): string {
  return `snapshots/${at}.json`;
}

function withinKeep(role: Role, now: string): boolean {
  return isOpen(role) || (role.closedOn !== null && Date.parse(now) - Date.parse(role.closedOn) <= KEEP_CLOSED_DAYS * DAY_MILLISECONDS);
}

export function newestFirst(left: Role, right: Role): number {
  return right.listedOn.localeCompare(left.listedOn) || left.id.localeCompare(right.id);
}

function freshId(name: string, taken: Set<string>): string {
  const base = slugify(name) || "institution";
  let id = base;
  for (let attempt = 2; taken.has(id); attempt += 1) {
    id = `${base}-${attempt}`;
  }
  taken.add(id);
  return id;
}

export async function buildDocument(db: Database, catalogue: readonly CatalogueEntry[], now: string): Promise<RoleDocument> {
  const roles = (await readAllRoles(db)).map((stored) => stored.role).filter((role) => withinKeep(role, now)).sort(newestFirst);
  const employers = new Set(roles.map((role) => role.employer));
  const known: Organisation[] = catalogue
    .filter((entry) => employers.has(entry.name))
    .map((entry) => ({ id: entry.id, name: entry.name, textBasis: "public" }));
  const taken = new Set([...catalogue.map((entry) => entry.id), ...known.map((entry) => entry.id)]);
  const named = new Set(catalogue.map((entry) => entry.name));
  const others: Organisation[] = [...employers].filter((name) => !named.has(name)).sort().map((name) => ({ id: freshId(name, taken), name, textBasis: "public" }));
  const organisations = [...known, ...others];
  return { about: ABOUT, organisations, roles };
}

function openCountOf(text: string | null): number {
  if (text === null) {
    return 0;
  }
  return parseRoleDocument(JSON.parse(text)).roles.filter(isOpen).length;
}

function maskConfirmation(document: RoleDocument): string {
  return documentJson({ ...document, roles: document.roles.map((role) => ({ ...role, confirmedOpenAt: "" })) });
}

export type PublishResult =
  | { readonly published: true; readonly key: string; readonly open: number }
  | { readonly published: false; readonly reason: "held" | "unchanged" | "nothing-to-publish"; readonly open: number };

export async function publishSnapshot(db: Database, store: ObjectStore, catalogue: readonly CatalogueEntry[], now: string): Promise<PublishResult> {
  const document = await buildDocument(db, catalogue, now);
  const open = document.roles.filter(isOpen).length;
  const pointer = await readPointer(db);
  const previousText = pointer.snapshotKey === null ? null : await store.get(pointer.snapshotKey);
  const previousOpen = openCountOf(previousText);
  if (publishHeld(previousOpen, open)) {
    await recordEvent(db, { at: now, kind: "publish.held", roleId: null, detail: { previousOpen, nextOpen: open } });
    return { published: false, reason: "held", open };
  }
  if (previousText !== null && maskConfirmation(parseRoleDocument(JSON.parse(previousText))) === maskConfirmation(document)) {
    return { published: false, reason: "unchanged", open };
  }
  if (document.roles.length === 0) {
    return { published: false, reason: "nothing-to-publish", open };
  }
  const key = snapshotKey(now);
  await store.put(key, documentJson(document));
  await movePointer(db, key, now);
  await recordEvent(db, { at: now, kind: "snapshot.published", roleId: null, detail: { key, open, previousOpen } });
  return { published: true, key, open };
}
