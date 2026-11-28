export type Block =
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly string[] };

export type RoleKind = "company" | "academic";

export const POSITIONS = ["Postdoc", "PhD place", "Faculty", "Research engineer", "Staff", "Facility"] as const;

export type Position = (typeof POSITIONS)[number];

export function isPosition(value: string): value is Position {
  return POSITIONS.some((position) => position === value);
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
  readonly modalityBasis: ModalityBasis;
  readonly listedOn: string;
  readonly confirmedOpenAt: string;
  readonly updatedAt: string;
  readonly closedOn: string | null;
  readonly foundAt: string | null;
  readonly applyUrl: string;
  readonly description: readonly Block[];
  readonly drawn: boolean;
  readonly kind: RoleKind;
  readonly position: Position | null;
  readonly deadline: string | null;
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

export type ModalityBasis = "title" | "organisation" | "none";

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
