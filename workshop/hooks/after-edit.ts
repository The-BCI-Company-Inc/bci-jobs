import { run } from "../run.ts";
import { editedFile } from "./hook-input.ts";

const file = editedFile();
if (file !== undefined) {
  const failures: string[] = [];
  if (file === "parts.json") {
    const generated = run("node", ["workshop/generate.ts"]);
    if (!generated.ok) {
      failures.push(generated.output);
    }
  }
  if (/\.(ts|astro)$/.test(file)) {
    const linted = run("pnpm", ["exec", "eslint", "--max-warnings", "0", file]);
    if (!linted.ok) {
      failures.push(linted.output);
    }
  }
  const repository = run("node", ["workshop/check-repository.ts"]);
  if (!repository.ok) {
    failures.push(repository.output);
  }
  if (failures.length > 0) {
    console.error(`${file} breaks a rule of this repository. Fix it as the message says:\n${failures.join("\n")}`);
    process.exit(2);
  }
}
