import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { fetchLive } from "./live-fetch.ts";
import { run } from "./run.ts";
import { readText, removeDirectory, repositoryRoot, writeText } from "./repository.ts";

const BOOTSTRAP = process.argv.includes("--bootstrap");
const DATABASE = "bci-jobs";
const BUCKET = "bci-jobs-data";

function accountId(): string {
  const match = /"account_id":\s*"([0-9a-f]{32})"/.exec(readText("wrangler.jsonc"));
  if (match?.[1] === undefined) {
    console.error("wrangler.jsonc must pin the account_id, so a deploy cannot reach another account.");
    process.exit(1);
  }
  return match[1];
}

const environment = { CLOUDFLARE_ACCOUNT_ID: accountId() };

function step(label: string, command: string, args: readonly string[], extra: Readonly<Record<string, string>> = {}): string {
  const result = run(command, args, { ...environment, ...extra });
  if (!result.ok) {
    console.error(`${label} failed:\n${result.output.split("\n").slice(-25).join("\n")}`);
    process.exit(1);
  }
  console.log(`done: ${label}`);
  return result.output;
}

function wrangler(label: string, args: readonly string[], extra: Readonly<Record<string, string>> = {}): string {
  return step(label, "pnpm", ["exec", "wrangler", ...args], extra);
}

const status = step("git status", "git", ["status", "--porcelain"]);
if (status.trim() !== "") {
  console.error(`The working tree is not clean, so what is deployed would not be what is committed:\n${status}`);
  process.exit(1);
}
step("fetch origin", "git", ["fetch", "origin", "main"]);
const behind = step("compare with origin", "git", ["rev-list", "--count", "HEAD...origin/main"]).trim();
if (behind !== "0") {
  console.error("HEAD and origin/main differ. Push (or pull) first, so what is live is what is on main.");
  process.exit(1);
}
step("pnpm check", "pnpm", ["check"]);

const databases = wrangler("list databases", ["d1", "list", "--json"]);
if (!databases.includes(`"name": "${DATABASE}"`)) {
  wrangler("create database", ["d1", "create", DATABASE]);
}
const buckets = wrangler("list buckets", ["r2", "bucket", "list"]);
if (!buckets.includes(BUCKET)) {
  wrangler("create bucket", ["r2", "bucket", "create", BUCKET]);
}
wrangler("apply migrations", ["d1", "migrations", "apply", DATABASE, "--remote", "--env", "production"]);

const snapshot = await fetchLive(`${SITE_ORIGIN}/snapshot.json`).catch(() => undefined);
const snapshotExists = snapshot?.status === 200;
if (BOOTSTRAP && snapshotExists) {
  console.error("A snapshot is already published, so this is not a first deploy. Run without --bootstrap.");
  process.exit(1);
}
if (!BOOTSTRAP && !snapshotExists) {
  console.error("No snapshot is published yet, so the build cannot fetch one. For the very first deploy run with --bootstrap.");
  process.exit(1);
}
const SECRETS_DIRECTORY = ".scratch/first-secrets";
const message = `release ${step("revision", "git", ["rev-parse", "--short", "HEAD"]).trim()}`;
if (BOOTSTRAP) {
  mkdirSync(join(repositoryRoot, SECRETS_DIRECTORY), { recursive: true });
  writeText(`${SECRETS_DIRECTORY}/secrets.env`, `MAIL_SECRET=${randomBytes(32).toString("hex")}\nDEPLOY_HOOK_URL=\nOWNER_EMAIL=\n`);
}
const output = wrangler(
  "deploy",
  ["deploy", "--env", "production", "--message", message, ...(BOOTSTRAP ? ["--secrets-file", `${SECRETS_DIRECTORY}/secrets.env`] : [])],
  BOOTSTRAP ? { BOOTSTRAP: "1" } : {},
);
removeDirectory(SECRETS_DIRECTORY);
const redirect = wrangler("deploy the www redirect", ["deploy", "-c", "wrangler.www.jsonc", "--message", message]);
console.log(redirect.split("\n").slice(-4).join("\n"));
console.log(output.split("\n").slice(-12).join("\n"));
