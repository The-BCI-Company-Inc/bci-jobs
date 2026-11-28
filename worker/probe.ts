import catalogueFile from "../data/organisations.json";
import { parseCatalogue, parseDocumentedApis } from "../src/core/catalogue.ts";
import { adapterFor } from "./adapters/index.ts";
import { vendorOrigin } from "./adapters/vendor-hosts.ts";
import { makeClient } from "./runtime.ts";

export default {
  async fetch(): Promise<Response> {
    const catalogue = parseCatalogue(catalogueFile);
    const documented = new Set(parseDocumentedApis(catalogueFile));
    const hosts = new Set(catalogue.filter((entry) => documented.has(entry.vendor)).map((entry) => new URL(vendorOrigin(entry.vendor, entry.token)).host));
    const client = makeClient(hosts);
    const results = await Promise.all(
      [...new Set(catalogue.map((entry) => new URL(adapterFor(entry.vendor)?.listUrl(entry.token) ?? "").host))].map(async (host) => {
        const rows: { organisation: string; vendor: string; kind: string; count: number | null }[] = [];
        for (const entry of catalogue.filter((candidate) => new URL(adapterFor(candidate.vendor)?.listUrl(candidate.token) ?? "").host === host)) {
          const adapter = adapterFor(entry.vendor);
          const answer = await client.get(adapter?.listUrl(entry.token) ?? "");
          let count: number | null = null;
          if (answer.kind === "ok" && adapter !== undefined) {
            try {
              count = adapter.parseList(answer.body, entry.token).length;
            } catch {
              rows.push({ organisation: entry.id, vendor: entry.vendor, kind: "unreadable", count });
              continue;
            }
          }
          rows.push({ organisation: entry.id, vendor: entry.vendor, kind: answer.kind, count });
        }
        return rows;
      }),
    );
    return new Response(JSON.stringify({ rows: results.flat(), events: client.events }), { headers: { "content-type": "application/json" } });
  },
};
