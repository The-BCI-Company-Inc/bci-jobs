import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readEnvironment } from "../src/data/environment.ts";
import { repositoryRoot } from "./repository.ts";

if (readEnvironment("BOOTSTRAP") !== "1") {
  process.exit(1);
}

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>BCI.JOBS</title></head><body><h1>BCI.JOBS</h1><p>The first list of brain computer interface roles is being collected. Check back in a few minutes.</p></body></html>\n`;
const directory = process.argv[2] ?? join(repositoryRoot, "dist");
rmSync(directory, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, "index.html"), page);
writeFileSync(join(directory, "404.html"), page);
console.log("placeholder site written to dist for the first deploy");
