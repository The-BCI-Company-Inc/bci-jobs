import { run } from "./run.ts";

interface Step {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly build: boolean;
  readonly slow?: boolean;
}

const steps: readonly Step[] = [
  { name: "types (core, no platform)", command: "pnpm", args: ["exec", "tsc", "-p", "src/core", "--noEmit"], build: false },
  { name: "types", command: "pnpm", args: ["exec", "tsc", "--noEmit"], build: false },
  { name: "cloudflare types from wrangler.jsonc", command: "pnpm", args: ["exec", "wrangler", "types", "--strict-vars=false"], build: false },
  { name: "types (worker)", command: "pnpm", args: ["exec", "tsc", "-p", "worker", "--noEmit"], build: false },
  { name: "lint (rules the repository refuses)", slow: true, command: "pnpm", args: ["exec", "eslint", ".", "--max-warnings", "0"], build: false },
  { name: "generated files match their source", command: "node", args: ["workshop/generate.ts", "--check"], build: false },
  { name: "parts, names and wiring", command: "node", args: ["workshop/check-repository.ts"], build: false },
  { name: "tests", slow: true, command: "pnpm", args: ["exec", "vitest", "run"], build: false },
  { name: "astro check (pages)", command: "pnpm", args: ["exec", "astro", "check"], build: true },
  { name: "build", command: "pnpm", args: ["exec", "astro", "build"], build: true },
  { name: "built site (size, images, html, hosts, sitemap)", command: "node", args: ["workshop/check-dist.ts"], build: true },
];

const staticOnly = process.argv.includes("--static") || process.argv.includes("--for-build");
const forBuild = process.argv.includes("--for-build");
const failures: string[] = [];

for (const step of steps) {
  if ((staticOnly && step.build) || (forBuild && step.slow === true)) {
    continue;
  }
  const started = Date.now();
  const result = run(step.command, step.args);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${result.ok ? "pass" : "FAIL"}  ${step.name}  (${seconds}s)`);
  if (!result.ok) {
    failures.push(step.name);
    console.log(result.output.trimEnd().split("\n").map((line) => `      ${line}`).join("\n"));
    break;
  }
}

if (failures.length > 0) {
  console.error(`\npnpm check failed at: ${failures.join(", ")}`);
  process.exit(1);
}
console.log("\npnpm check passed");
