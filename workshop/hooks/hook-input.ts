import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { repositoryRoot } from "../repository.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function editedFile(): string | undefined {
  const raw: unknown = JSON.parse(readFileSync(0, "utf8"));
  const input = isRecord(raw) ? raw["tool_input"] : undefined;
  const path = isRecord(input) ? input["file_path"] : undefined;
  if (typeof path !== "string") {
    return undefined;
  }
  const relativePath = relative(repositoryRoot, path);
  return relativePath.startsWith("..") ? undefined : relativePath;
}
