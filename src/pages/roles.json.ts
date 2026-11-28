import { encodeRoleList } from "../core/files.ts";
import { loadRoles } from "../data/source.ts";

export function GET(): Response {
  return new Response(encodeRoleList(loadRoles()), { headers: { "content-type": "application/json" } });
}
