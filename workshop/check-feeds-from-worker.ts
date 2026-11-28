import { Resolver } from "node:dns/promises";
import { SITE_ORIGIN } from "../src/core/site.ts";
import { asFields, asList, textField } from "../src/core/door.ts";
import { run } from "./run.ts";
import { writeText } from "./repository.ts";

const ACCOUNT = "1f64a0c021df0c538676849a08b7462b";
const CONFIG = "workshop/probe/wrangler.jsonc";
const environment = { CLOUDFLARE_ACCOUNT_ID: ACCOUNT };

async function reachable(address: string): Promise<string> {
  const host = new URL(address).hostname;
  const resolver = new Resolver();
  resolver.setServers(["1.1.1.1"]);
  let last = "no attempt";
  for (let attempt = 0; attempt < 18; attempt += 1) {
    try {
      const [ip] = await resolver.resolve4(host);
      const answered = run("curl", ["-s", "-m", "120", "--resolve", `${host}:443:${ip ?? ""}`, "-A", `probe check for ${SITE_ORIGIN}`, address]);
      if (answered.ok && answered.output.startsWith("{")) {
        return answered.output;
      }
      last = answered.output.slice(0, 200);
    } catch (error) {
      last = String(error);
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10000);
    });
  }
  throw new Error(`The probe never answered at ${address}: ${last}`);
}

const deployed = run("pnpm", ["exec", "wrangler", "deploy", "-c", CONFIG], environment);
if (!deployed.ok) {
  console.error(deployed.output);
  process.exit(1);
}
const address = /https:\/\/[a-z0-9.-]+\.workers\.dev/.exec(deployed.output)?.[0];
try {
  if (address === undefined) {
    throw new Error(`The probe's address was not in the deploy output:\n${deployed.output}`);
  }
  const body = asFields(JSON.parse(await reachable(address)), "probe answer");
  const rows = asList(body["rows"], "probe answer.rows").map((row, index) => asFields(row, `rows[${index}]`));
  let bad = 0;
  for (const row of rows) {
    const kind = textField(row, "kind", "row");
    if (kind !== "ok" && kind !== "not-modified") {
      bad += 1;
    }
    console.log(`${kind.padEnd(10)} ${textField(row, "vendor", "row").padEnd(11)} ${textField(row, "organisation", "row")} ${String(row["count"])}`);
  }
  writeText("docs/feeds-from-worker.json", `${JSON.stringify({ at: new Date().toISOString(), rows: rows.map((row) => ({ organisation: row["organisation"], vendor: row["vendor"], kind: row["kind"], count: row["count"] })) }, null, 2)}\n`);
  console.log(`${rows.length - bad} of ${rows.length} sources answered from a Cloudflare Worker`);
  if (bad > 0) {
    process.exitCode = 1;
  }
} finally {
  const removed = run("pnpm", ["exec", "wrangler", "delete", "-c", CONFIG, "--force"], environment);
  console.log(removed.ok ? "probe Worker removed" : `probe Worker NOT removed:\n${removed.output}`);
}
