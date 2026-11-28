import { pngDimensions } from "./dist-rules.ts";
import { readBytes } from "./repository.ts";

const screens = [
  "list-desktop",
  "list-filtered",
  "email-panel",
  "list-page2-bottom",
  "role-long-top",
  "role-long-full",
  "role-none",
  "joined",
  "phone-list",
  "phone-filters",
  "phone-email-sheet",
  "phone-role-long",
];
const mineOnly = ["mine-role-short", "mine-role-closed", "mine-phone-role-closed"];

const expected = [...screens.flatMap((screen) => [`mine-${screen}`, `prototype-${screen}`]), ...mineOnly];
const missing = expected.filter((name) => pngDimensions(readBytes(`docs/pictures/${name}.png`) ?? new Uint8Array()) === undefined);

if (missing.length > 0) {
  console.error(`Pictures missing or not PNG in docs/pictures: ${missing.join(", ")}. Walk the site in a browser of your own and save one picture of each, mine- and prototype- side by side.`);
  process.exit(1);
}
console.log(`${expected.length} pictures present in docs/pictures`);
