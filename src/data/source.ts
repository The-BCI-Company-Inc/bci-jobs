import { parseRoleFile } from "../core/parse.ts";
import { refuseDrawn } from "../core/production.ts";
import { type Role } from "../core/role.ts";
import { readEnvironment } from "./environment.ts";
import { readRepositoryText } from "./files.ts";

export function loadRoles(environment: (name: string) => string | undefined = readEnvironment): readonly Role[] {
  const raw: unknown = JSON.parse(readRepositoryText("fixtures/roles.json"));
  const roles = parseRoleFile(raw);
  if (environment("ENVIRONMENT") === "production") {
    refuseDrawn(roles);
  }
  return roles;
}
