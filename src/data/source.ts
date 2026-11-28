import { parseRoleFile } from "../core/parse.ts";
import { type Role } from "../core/role.ts";
import { readRepositoryText } from "./files.ts";

export function loadRoles(): readonly Role[] {
  const raw: unknown = JSON.parse(readRepositoryText("fixtures/roles.json"));
  return parseRoleFile(raw);
}
