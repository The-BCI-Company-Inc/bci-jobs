import { withinTextCap } from "../core/html-door.ts";
import { parseRoleFile } from "../core/parse.ts";
import { refuseDrawn } from "../core/production.ts";
import { type Role } from "../core/role.ts";
import { readEnvironment } from "./environment.ts";
import { readRepositoryText, repositoryFileExists } from "./files.ts";

export const SNAPSHOT_FILE = "data/roles.snapshot.json";
export const SNAPSHOT_KEY_FILE = "data/roles.snapshot.key";

export function loadRoles(environment: (name: string) => string | undefined = readEnvironment, hasSnapshot: () => boolean = () => repositoryFileExists(SNAPSHOT_FILE)): readonly Role[] {
  const production = environment("ENVIRONMENT") === "production";
  const file = production && hasSnapshot() ? SNAPSHOT_FILE : "fixtures/roles.json";
  const raw: unknown = JSON.parse(readRepositoryText(file));
  const roles = parseRoleFile(raw).map((role): Role => ({ ...role, description: withinTextCap(role.description) }));
  if (production) {
    refuseDrawn(roles);
  }
  return roles;
}

export function loadSnapshotKey(environment: (name: string) => string | undefined = readEnvironment): string | null {
  return environment("ENVIRONMENT") === "production" && repositoryFileExists(SNAPSHOT_KEY_FILE) ? readRepositoryText(SNAPSHOT_KEY_FILE).trim() : null;
}
