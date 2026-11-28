import { WORKER_FIRST_PATHS } from "../worker/serve.ts";
import { COLLECT_CRON, DATASET_CRON, DIGEST_CRON, REGISTRY_CRON, SHADOW_CRON, WATCHDOG_CRON } from "../worker/schedule.ts";
import { readText, fileExists, listFiles } from "./repository.ts";
import { run } from "./run.ts";
import { parsePartsTable } from "./parts.ts";
import { employerTextViolations, identityViolations, importViolations, wiringViolations, type Violation } from "./rules.ts";
import { readEnvironment } from "../src/data/environment.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function forbiddenHashes(): Set<string> {
  const raw: unknown = JSON.parse(readText("workshop/forbidden-words.json"));
  const hashes = isRecord(raw) ? raw["hashes"] : undefined;
  if (!Array.isArray(hashes) || !hashes.every((hash): hash is string => typeof hash === "string")) {
    throw new Error("workshop/forbidden-words.json must hold a list of hashes");
  }
  return new Set(hashes);
}

const table = parsePartsTable(JSON.parse(readText("parts.json")));
const sourceFiles = [
  ...listFiles("src", (path) => /\.(ts|astro)$/.test(path)),
  ...listFiles("workshop", (path) => path.endsWith(".ts")),
  ...listFiles("tests", (path) => path.endsWith(".ts")),
  ...Object.keys(table.rootFiles).filter((file) => file.endsWith(".ts")),
];

const found: Violation[] = [];
for (const file of sourceFiles) {
  found.push(...importViolations(table, file, readText(file)));
  found.push(...employerTextViolations(file, readText(file)));
}

const hashes = forbiddenHashes();
const textFiles = [
  ...listFiles(".", (path) => /\.(ts|astro|json|md|css|yml|yaml|html|mjs|txt)$/.test(path) && !/(^|\/)(node_modules|dist|\.astro|\.git|\.scratch|\.wrangler)\//.test(path) && !path.endsWith("pnpm-lock.yaml") && !path.endsWith("forbidden-words.json") && !path.endsWith("worker-configuration.d.ts") && !path.endsWith("data/roles.snapshot.json")),
];
for (const file of textFiles) {
  found.push(...identityViolations(file, readText(file), hashes));
}

const hooksPath = fileExists(".git") ? run("git", ["config", "core.hooksPath"]).output.trim() : undefined;
found.push(
  ...wiringViolations({
    preCommit: fileExists(".githooks/pre-commit") ? readText(".githooks/pre-commit") : undefined,
    wranglerConfig: fileExists("wrangler.jsonc") ? readText("wrangler.jsonc") : undefined,
    claudeSettings: fileExists(".claude/settings.json") ? readText(".claude/settings.json") : undefined,
    hooksPath,
    inCi: readEnvironment("CI") !== undefined || hooksPath === undefined,
    crons: [COLLECT_CRON, DIGEST_CRON, DATASET_CRON, WATCHDOG_CRON, SHADOW_CRON, REGISTRY_CRON],
    workerPaths: WORKER_FIRST_PATHS,
  }),
);

if (found.length > 0) {
  for (const violation of found) {
    console.error(`${violation.file}: ${violation.message}`);
  }
  console.error(`\n${found.length} repository rule violation(s).`);
  process.exit(1);
}
console.log(`repository rules: ${sourceFiles.length} source files and ${textFiles.length} text files hold`);
