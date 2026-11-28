import { SITE_ORIGIN } from "../src/core/site.ts";
import { pngDimensions } from "./dist-rules.ts";
import { fileExists, readBytes, readText } from "./repository.ts";

const WALKS: Readonly<Record<string, { readonly folder: string; readonly pictures: readonly string[] }>> = {
  visitor: { folder: "docs/pictures/live", pictures: ["live-list-desktop", "live-role-desktop", "live-list-phone", "live-role-phone", "live-email-form-phone", "live-email-sent-phone", "live-status-desktop"] },
  academic: { folder: "docs/pictures/academic", pictures: ["academic-list-desktop", "academic-role-desktop", "academic-list-phone", "academic-role-phone", "lab-door-desktop", "lab-door-phone", "lab-confirm-phone", "lab-removed-phone"] },
};

const walk = WALKS[process.argv[2] ?? "visitor"];
if (walk === undefined) {
  console.error(`Name a walk to check: ${Object.keys(WALKS).join(" or ")}.`);
  process.exit(1);
}
const REQUIRED = walk.pictures;

function walkedOrigin(folder: string): string | undefined {
  if (!fileExists(`${folder}/walk.json`)) {
    return undefined;
  }
  const parsed: unknown = JSON.parse(readText(`${folder}/walk.json`));
  if (typeof parsed !== "object" || parsed === null || !("origin" in parsed)) {
    return undefined;
  }
  return typeof parsed.origin === "string" ? parsed.origin : undefined;
}

const missing = REQUIRED.filter((name) => pngDimensions(readBytes(`${walk.folder}/${name}.png`) ?? new Uint8Array()) === undefined);
const origin = walkedOrigin(walk.folder);
if (origin !== SITE_ORIGIN) {
  console.error(`${walk.folder}/walk.json must name the origin that was walked (${SITE_ORIGIN}); it says ${origin ?? "nothing"}. Walk the live site and record where.`);
  process.exit(1);
}
if (missing.length > 0) {
  console.error(`Pictures from the live site are missing or not PNG in ${walk.folder}: ${missing.join(", ")}.`);
  process.exit(1);
}
console.log(`${REQUIRED.length} pictures of the live site present`);
