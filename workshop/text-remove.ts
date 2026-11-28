import { readText, writeText } from "./repository.ts";
import { run } from "./run.ts";
import { organisationFromArguments, removeText } from "./text-removal.ts";

const organisation = organisationFromArguments(process.argv.slice(2));
if (organisation === undefined) {
  console.error("Usage: pnpm text:remove -- --org <organisation id>\nRemoves every description of one organisation from the data, sets its text basis to none, and rebuilds the site.");
  process.exit(2);
}

const file = "fixtures/roles.json";
let updated: string;
try {
  updated = removeText(readText(file), organisation);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
writeText(file, updated);
console.log(`${organisation}: descriptions removed from ${file}, text basis set to none. Rebuilding.`);

const build = run("pnpm", ["exec", "astro", "build"]);
if (!build.ok) {
  console.error(build.output);
  process.exit(1);
}
console.log("Rebuilt. Commit the data change to publish the removal.");
