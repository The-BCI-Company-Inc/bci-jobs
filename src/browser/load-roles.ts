import { parseListedRoles } from "../core/parse.ts";
import { type ListedRole } from "../core/role.ts";

let loading: Promise<readonly ListedRole[]> | undefined;

export function loadRoles(): Promise<readonly ListedRole[]> {
  loading ??= fetch("/roles.json").then(async (response) => {
    if (!response.ok) {
      throw new Error(`roles.json answered ${response.status}`);
    }
    const raw: unknown = await response.json();
    return parseListedRoles(raw);
  });
  return loading;
}
