import { describe, expect, test } from "vitest";
import { handleRequest } from "../../worker/serve.ts";
import { openLocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "./memory-store.ts";

const ORIGIN = "https://bci.jobs";
const PATHS = ["/snapshot.json", "/status", "/data/LICENSE.txt", "/data/roles.json", "/data/events.jsonl", "/role/some-role/", "/confirm/?t=x", "/unsubscribe/?t=x", "/api/subscribe", "/", "/anything/"];

describe("Cloudflare Web Analytics can reach every page", () => {
  test("no answer of the Worker forbids transforming the page or sets a content policy that would block the beacon", async () => {
    const clean = await openLocalDatabase("analytics-headers");
    try {
      const assets = { fetch: () => Promise.resolve(new Response("<html></html>", { headers: { "content-type": "text/html" } })) };
      for (const path of PATHS) {
        const response = await handleRequest(new Request(`${ORIGIN}${path}`), { assets, db: clean.db, store: memoryStore(), mail: null });
        expect(response.headers.get("cache-control") ?? "", path).not.toContain("no-transform");
        expect(response.headers.get("content-security-policy"), path).toBeNull();
      }
    } finally {
      await clean.dispose();
    }
  }, 60000);
});
