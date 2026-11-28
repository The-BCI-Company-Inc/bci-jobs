import { sitemapXml } from "../core/files.ts";
import { loadRoles } from "../data/source.ts";

export function GET(): Response {
  return new Response(sitemapXml(loadRoles()), { headers: { "content-type": "application/xml" } });
}
