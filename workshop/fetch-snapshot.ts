import { parseRoleDocument } from "../src/core/parse.ts";
import { isOpen } from "../src/core/role.ts";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { SNAPSHOT_FILE, SNAPSHOT_KEY_FILE } from "../src/data/source.ts";
import { writeText } from "./repository.ts";

const SNAPSHOT_KEY_HEADER = "x-snapshot-key";

function sourceFrom(argumentsList: readonly string[]): string {
  const at = argumentsList.indexOf("--from");
  return at >= 0 && argumentsList[at + 1] !== undefined ? (argumentsList[at + 1] ?? "") : `${SITE_ORIGIN}/snapshot.json`;
}

const source = sourceFrom(process.argv.slice(2));
const response = await fetch(source);
if (!response.ok) {
  console.error(`${source} answered ${response.status}. The build needs the published snapshot; collect once so the Worker has one.`);
  process.exit(1);
}
const text = await response.text();
const document = parseRoleDocument(JSON.parse(text));
if (document.roles.filter(isOpen).length === 0) {
  console.error(`${source} holds no open role; a build of an empty site is refused.`);
  process.exit(1);
}
writeText(SNAPSHOT_FILE, text);
writeText(SNAPSHOT_KEY_FILE, `${response.headers.get(SNAPSHOT_KEY_HEADER) ?? "unknown"}\n`);
console.log(`${document.roles.length} roles (${document.roles.filter(isOpen).length} open) written to ${SNAPSHOT_FILE}`);
