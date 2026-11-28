export interface RoleDescription {
  readonly text: string;
  readonly drawn: boolean;
}

export interface Role {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly employer: string;
  readonly lab: string | null;
  readonly places: readonly string[];
  readonly remote: boolean;
  readonly fn: string;
  readonly level: string;
  readonly pay: string | null;
  readonly modality: string;
  readonly listedOn: string;
  readonly confirmedOpenAt: string;
  readonly updatedAt: string;
  readonly closedOn: string | null;
  readonly foundAt: string | null;
  readonly applyUrl: string;
  readonly description: RoleDescription | null;
  readonly drawn: boolean;
}

export interface ListedRole {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly employer: string;
  readonly lab: string | null;
  readonly places: readonly string[];
  readonly remote: boolean;
  readonly fn: string;
  readonly level: string;
  readonly modality: string;
  readonly listedOn: string;
}

export const NOT_STATED = "Not stated";

export function listedRole(role: Role): ListedRole {
  return {
    id: role.id,
    slug: role.slug,
    title: role.title,
    employer: role.employer,
    lab: role.lab,
    places: role.places,
    remote: role.remote,
    fn: role.fn,
    level: role.level,
    modality: role.modality,
    listedOn: role.listedOn,
  };
}

export function isOpen(role: Role): boolean {
  return role.closedOn === null;
}
