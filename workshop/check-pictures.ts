import { pngDimensions } from "./dist-rules.ts";
import { readBytes } from "./repository.ts";

const screens = [
  "list-desktop",
  "list-filtered",
  "email-panel",
  "list-page2-bottom",
  "joined",
  "phone-list",
  "phone-filters",
  "phone-email-sheet",
];
const mineOnly = [
  "mine-role-long-top",
  "mine-role-long-full",
  "mine-role-short",
  "mine-role-none",
  "mine-role-nodesc-full",
  "mine-role-plain-full",
  "mine-role-closed",
  "mine-role-sticky-bar",
  "mine-phone-role-long",
  "mine-phone-role-more",
  "mine-phone-role-nodesc",
  "mine-phone-role-plain",
  "mine-phone-role-closed",
];

const expected = [...screens.flatMap((screen) => [`mine-${screen}`, `prototype-${screen}`]), ...mineOnly];
const missing = expected.filter((name) => pngDimensions(readBytes(`docs/pictures/${name}.png`) ?? new Uint8Array()) === undefined);

if (missing.length > 0) {
  console.error(`Pictures missing or not PNG in docs/pictures: ${missing.join(", ")}. Walk the site in a browser of your own and save one picture of each, mine- and prototype- side by side.`);
  process.exit(1);
}
console.log(`${expected.length} pictures present in docs/pictures`);
