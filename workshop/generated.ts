import { type PartsTable } from "./parts.ts";

export const generatedHeader = "Generated from parts.json by `pnpm generate`. Do not edit by hand: change parts.json and run `pnpm generate`.";

function partNote(table: PartsTable, name: string): string {
  const part = table.parts.find((candidate) => candidate.name === name);
  if (part === undefined) {
    throw new Error(`no part named ${name}`);
  }
  const uses = part.uses.length === 0 ? "nothing from this repository" : part.uses.join(", ");
  const packages = part.packages.length === 0 ? "none" : part.packages.join(", ");
  return [`# ${part.name}`, "", generatedHeader, "", part.holds, "", `May use parts: ${uses}.`, `May import packages: ${packages}.`, ""].join("\n");
}

export function renderOutputs(table: PartsTable): Record<string, string> {
  const outputs: Record<string, string> = {};
  for (const part of table.parts) {
    if (part.path !== ".") {
      outputs[`${part.path}/_PART.md`] = partNote(table, part.name);
    }
  }
  const rows = table.parts.map((part) => `| ${part.name} | \`${part.path}\` | ${part.holds} | ${part.uses.join(", ") || "-"} |`);
  outputs["PARTS.md"] = ["# Parts", "", generatedHeader, "", "| Part | Path | Holds | May use |", "| --- | --- | --- | --- |", ...rows, ""].join("\n");
  return outputs;
}

export function staleOutputs(outputs: Readonly<Record<string, string>>, current: (path: string) => string | undefined): string[] {
  return Object.entries(outputs)
    .filter(([path, content]) => current(path) !== content)
    .map(([path]) => path);
}
