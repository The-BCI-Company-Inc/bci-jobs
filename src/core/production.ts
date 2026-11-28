import { type Role } from "./role.ts";

export class DrawnRoleError extends Error {
  constructor(ids: readonly string[]) {
    super(`The production build refuses drawn roles and drawn descriptions, which are invented for the design: ${ids.join(", ")}. Swap the fixtures for the data system's source before shipping.`);
    this.name = "DrawnRoleError";
  }
}

export function refuseDrawn(roles: readonly Role[]): void {
  const drawn = roles.filter((role) => role.drawn || role.description?.drawn === true).map((role) => role.id);
  if (drawn.length > 0) {
    throw new DrawnRoleError(drawn);
  }
}
