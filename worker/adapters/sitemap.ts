import { DoorError } from "../../src/core/door.ts";
import { tag } from "../../src/core/feed.ts";

export interface SitemapEntry {
  readonly address: string;
  readonly lastModified: string | null;
}

export function sitemapEntries(body: string): readonly SitemapEntry[] {
  if (!body.includes("<urlset")) {
    throw new DoorError("sitemap", "the body is not a sitemap of addresses");
  }
  return [...body.matchAll(/<url>([\s\S]*?)<\/url>/g)].flatMap((match) => {
    const block = match[1] ?? "";
    const address = tag(block, "loc");
    return address === null || address === "" ? [] : [{ address, lastModified: tag(block, "lastmod") }];
  });
}
