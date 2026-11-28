import catalogueFile from "../data/organisations.json";
import { parseCatalogue } from "../src/core/catalogue.ts";
import { asFields, asList, textField } from "../src/core/door.ts";
import { readText } from "./repository.ts";

const record = asFields(JSON.parse(readText("docs/feeds-from-worker.json")), "docs/feeds-from-worker.json");
const answered = new Set(
  asList(record["rows"], "rows")
    .map((row, index) => asFields(row, `rows[${index}]`))
    .filter((row) => row["kind"] === "ok" || row["kind"] === "not-modified")
    .map((row) => textField(row, "organisation", "row")),
);
const missing = parseCatalogue(catalogueFile).filter((entry) => !answered.has(entry.id));
if (missing.length > 0) {
  console.error(`Not shown answering from a Cloudflare Worker in docs/feeds-from-worker.json: ${missing.map((entry) => entry.id).join(", ")}. Run node workshop/check-feeds-from-worker.ts.`);
  process.exit(1);
}
console.log(`${answered.size} organisations recorded as answering from a Cloudflare Worker (${String(record["at"])})`);
