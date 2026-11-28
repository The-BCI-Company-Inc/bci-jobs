import { documentJson, removeOrganisationText } from "../src/core/organisation.ts";
import { parseRoleDocument } from "../src/core/parse.ts";

export function removeText(fileText: string, organisationId: string): string {
  const raw: unknown = JSON.parse(fileText);
  return documentJson(removeOrganisationText(parseRoleDocument(raw), organisationId));
}

export function organisationFromArguments(args: readonly string[]): string | undefined {
  const words = args.filter((word) => word !== "--");
  const index = words.indexOf("--org");
  const value = index === -1 ? undefined : words[index + 1];
  return value === undefined || value.startsWith("--") ? undefined : value;
}
