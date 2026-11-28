import { readText } from "./repository.ts";
import { run } from "./run.ts";

const match = /"account_id":\s*"([0-9a-f]{32})"/.exec(readText("wrangler.jsonc"));
if (match?.[1] === undefined) {
  console.error("wrangler.jsonc must pin the account_id.");
  process.exit(1);
}
const version = process.argv[2];
const args = ["exec", "wrangler", "rollback", ...(version === undefined ? [] : [version]), "--env", "production", "--yes", "--message", "rollback from the repository"];
const result = run("pnpm", args, { CLOUDFLARE_ACCOUNT_ID: match[1] });
console.log(result.output.split("\n").slice(-15).join("\n"));
process.exit(result.ok ? 0 : 1);
