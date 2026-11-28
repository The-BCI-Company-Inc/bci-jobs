import { renderOutputs } from "../generated.ts";
import { parsePartsTable } from "../parts.ts";
import { readText } from "../repository.ts";
import { editedFile } from "./hook-input.ts";

const file = editedFile();
if (file !== undefined) {
  const outputs = Object.keys(renderOutputs(parsePartsTable(JSON.parse(readText("parts.json")))));
  if (outputs.includes(file)) {
    console.error(`${file} is generated from parts.json and is refused for hand edits. Edit parts.json, then run \`pnpm generate\`.`);
    process.exit(2);
  }
}
