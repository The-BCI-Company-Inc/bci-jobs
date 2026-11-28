import { type Role } from "./role.ts";

export type TextBasis = "none" | "public" | "consent";

export interface Organisation {
  readonly id: string;
  readonly name: string;
  readonly textBasis: TextBasis;
}

export interface RoleDocument {
  readonly about: string;
  readonly organisations: readonly Organisation[];
  readonly roles: readonly Role[];
}

export class UnknownOrganisationError extends Error {
  constructor(id: string, known: readonly Organisation[]) {
    super(`No organisation "${id}" in the data. Known organisations: ${known.map((organisation) => organisation.id).join(", ")}.`);
    this.name = "UnknownOrganisationError";
  }
}

export function removeOrganisationText(document: RoleDocument, id: string): RoleDocument {
  const organisation = document.organisations.find((candidate) => candidate.id === id);
  if (organisation === undefined) {
    throw new UnknownOrganisationError(id, document.organisations);
  }
  return {
    about: document.about,
    organisations: document.organisations.map((candidate) => (candidate.id === id ? { ...candidate, textBasis: "none" } : candidate)),
    roles: document.roles.map((role) => (role.employer === organisation.name ? { ...role, description: [] } : role)),
  };
}

export function documentJson(document: RoleDocument): string {
  const roles = document.roles.map((role) => ({ ...role, description: role.description.length === 0 ? null : role.description }));
  return `${JSON.stringify({ about: document.about, organisations: document.organisations, roles }, null, 2)}\n`;
}
