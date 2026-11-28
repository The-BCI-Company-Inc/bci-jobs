import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { renderOutputs, staleOutputs } from "./generated.ts";
import { parsePartsTable } from "./parts.ts";
import { readText, repositoryRoot } from "./repository.ts";

const raw: unknown = JSON.parse(readText("parts.json"));
const outputs = renderOutputs(parsePartsTable(raw));
const checkOnly = process.argv.includes("--check");

function currentContent(path: string): string | undefined {
  const full = join(repositoryRoot, path);
  return existsSync(full) ? readFileSync(full, "utf8") : undefined;
}

const stale = staleOutputs(outputs, currentContent);
if (!checkOnly) {
  for (const path of stale) {
    const full = join(repositoryRoot, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, outputs[path] ?? "");
    console.log(`wrote ${path}`);
  }
  stale.length = 0;
}

if (stale.length > 0) {
  console.error(`Generated files differ from their source: ${stale.join(", ")}. They are written only from parts.json: run \`pnpm generate\` and commit the result. Never edit them by hand.`);
  process.exit(1);
}
