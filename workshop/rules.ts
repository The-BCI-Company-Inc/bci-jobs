import ts from "typescript";
import { createHash } from "node:crypto";
import { type Part, type PartsTable, packageAllowed, packageName, partOfFile } from "./parts.ts";

export interface Violation {
  readonly file: string;
  readonly message: string;
}

export function importedSpecifiers(file: string, source: string): string[] {
  if (file.endsWith(".astro")) {
    return [...source.matchAll(/^\s*import\s+(?:[^"'\n]*?\s+from\s+)?["']([^"']+)["']/gm)].map((match) => match[1] ?? "");
  }
  return ts.preProcessFile(source, true, true).importedFiles.map((imported) => imported.fileName);
}

function resolveRelative(file: string, specifier: string): string {
  const parts = file.split("/").slice(0, -1);
  for (const segment of specifier.split("/")) {
    if (segment === "..") {
      parts.pop();
    } else if (segment !== ".") {
      parts.push(segment);
    }
  }
  return parts.join("/");
}

function describe(part: Part): string {
  return `${part.name} (${part.path})`;
}

export function importViolations(table: PartsTable, file: string, source: string): Violation[] {
  const home = partOfFile(table, file);
  if (home === undefined) {
    return [{ file, message: `This file belongs to no part. Add its folder to parts.json or move it into a part's folder.` }];
  }
  const found: Violation[] = [];
  for (const specifier of importedSpecifiers(file, source)) {
    if (specifier.startsWith(".")) {
      const target = partOfFile(table, resolveRelative(file, specifier));
      if (target === undefined) {
        found.push({ file, message: `Imports "${specifier}", which is in no part. Keep imports inside the parts listed in parts.json.` });
      } else if (target.name !== home.name && !home.uses.includes(target.name)) {
        found.push({
          file,
          message: `Part ${describe(home)} imports from ${describe(target)} ("${specifier}"), which parts.json does not allow. Move the shared piece into a part both may use, or change the table with a reason.`,
        });
      }
    } else if (!packageAllowed(home, packageName(specifier)) && !packageAllowed(home, specifier)) {
      found.push({
        file,
        message: `Part ${describe(home)} imports the package "${specifier}", which parts.json does not list for it. Do the work in a part that may, or add the package to the table with a reason.`,
      });
    }
  }
  return found;
}

export function sha256(word: string): string {
  return createHash("sha256").update(word).digest("hex");
}

const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const allowedEmailDomains = ["example.com", "example.org", "bci.jobs"];

export function identityViolations(file: string, text: string, forbiddenHashes: ReadonlySet<string>): Violation[] {
  const found: Violation[] = [];
  for (const email of text.match(emailPattern) ?? []) {
    const domain = email.split("@")[1]?.toLowerCase() ?? "";
    if (!allowedEmailDomains.includes(domain)) {
      found.push({ file, message: `An email address ("${email.slice(0, 3)}…") is in the repository. Addresses are data held outside it; use example.com for a placeholder.` });
    }
  }
  const words = new Set(text.toLowerCase().match(/[a-z0-9][a-z0-9_-]*/g) ?? []);
  for (const word of words) {
    const candidates = [word, ...word.split(/[-_]/)];
    if (candidates.some((candidate) => forbiddenHashes.has(sha256(candidate)))) {
      found.push({ file, message: `A name of the owner, a machine or an account appears in the repository. The product names kinds, never the owner's setup: remove it and describe the kind of thing instead.` });
      break;
    }
  }
  return found;
}

export function wiringViolations(inputs: {
  readonly preCommit: string | undefined;
  readonly wranglerConfig: string | undefined;
  readonly claudeSettings: string | undefined;
  readonly hooksPath: string | undefined;
  readonly inCi: boolean;
  readonly crons?: readonly string[];
  readonly workerPaths?: readonly string[];
}): Violation[] {
  const found: Violation[] = [];
  for (const cron of inputs.crons ?? []) {
    if ((inputs.wranglerConfig ?? "").split(`"${cron}"`).length - 1 < 2) {
      found.push({ file: "wrangler.jsonc", message: `The schedule "${cron}" must be in the triggers of both the default and the production configuration, or the job it names never runs there.` });
    }
  }
  for (const path of inputs.workerPaths ?? []) {
    if (!(inputs.wranglerConfig ?? "").includes(`"${path}"`)) {
      found.push({ file: "wrangler.jsonc", message: `The Worker answers "${path}" but it is not in assets.run_worker_first. A browser opening that address would be given the static 404 page and the Worker would never run.` });
    }
  }
  if (!inputs.preCommit?.includes("pnpm check")) {
    found.push({ file: ".githooks/pre-commit", message: "The commit hook must run `pnpm check`." });
  }
  if (!inputs.wranglerConfig?.includes("pnpm check")) {
    found.push({ file: "wrangler.jsonc", message: "The production build command in wrangler.jsonc must run `pnpm check`, so a deploy cannot skip the checks." });
  }
  if ((inputs.wranglerConfig ?? "").split('"account_id"').length - 1 < 2) {
    found.push({ file: "wrangler.jsonc", message: "The account_id must be pinned in both the default and the production configuration, so a deploy can only reach the BCI account." });
  }
  if (inputs.claudeSettings === undefined || !inputs.claudeSettings.includes("before-edit") || !inputs.claudeSettings.includes("after-edit")) {
    found.push({ file: ".claude/settings.json", message: "The edit hooks (before-edit and after-edit) must be wired in .claude/settings.json." });
  }
  if (!inputs.inCi && inputs.hooksPath !== ".githooks") {
    found.push({ file: ".git/config", message: "git is not using .githooks. Run `pnpm install` (its prepare step sets it) or `git config core.hooksPath .githooks`." });
  }
  return found;
}

const EMPLOYER_TEXT_FILES = new Set(["src/site/RoleView.astro", "src/core/describe.ts"]);

export function employerTextViolations(file: string, source: string): Violation[] {
  if (!EMPLOYER_TEXT_FILES.has(file)) {
    return [];
  }
  const pattern = /set:html|innerHTML|insertAdjacentHTML|<Fragment\s+set:|dangerouslySetInnerHTML/;
  const found = pattern.exec(source);
  return found === null
    ? []
    : [{ file, message: `Uses ${found[0]}. An employer's text reaches the page only as blocks rendered as escaped text; never put it through markup injection.` }];
}
