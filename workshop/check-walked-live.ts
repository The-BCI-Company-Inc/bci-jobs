import { SITE_ORIGIN } from "../src/core/site.ts";
import { pngDimensions } from "./dist-rules.ts";
import { fileExists, readBytes, readText } from "./repository.ts";

const REQUIRED = ["live-list-desktop", "live-role-desktop", "live-closed-role-desktop", "live-list-phone", "live-role-phone", "live-email-confirm-phone", "live-status-desktop"];

function walkedOrigin(): string | undefined {
  if (!fileExists("docs/pictures/live/walk.json")) {
    return undefined;
  }
  const parsed: unknown = JSON.parse(readText("docs/pictures/live/walk.json"));
  if (typeof parsed !== "object" || parsed === null || !("origin" in parsed)) {
    return undefined;
  }
  return typeof parsed.origin === "string" ? parsed.origin : undefined;
}

const missing = REQUIRED.filter((name) => pngDimensions(readBytes(`docs/pictures/live/${name}.png`) ?? new Uint8Array()) === undefined);
const origin = walkedOrigin();
if (origin !== SITE_ORIGIN) {
  console.error(`docs/pictures/live/walk.json must name the origin that was walked (${SITE_ORIGIN}); it says ${origin ?? "nothing"}. Walk the live site as a visitor and record where.`);
  process.exit(1);
}
if (missing.length > 0) {
  console.error(`Pictures from the live site are missing or not PNG in docs/pictures/live: ${missing.join(", ")}.`);
  process.exit(1);
}
console.log(`${REQUIRED.length} pictures of the live site present`);
