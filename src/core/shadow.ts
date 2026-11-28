import { DoorError, asFields, asList, textField, textOrNullField } from "./door.ts";

export type ChannelKind = "feed" | "sitemap" | "links";

export interface Channel {
  readonly id: string;
  readonly kind: ChannelKind;
  readonly url: string;
  readonly linkPattern: string | null;
}

export interface ShadowItem {
  readonly key: string;
  readonly title: string;
  readonly published: string | null;
}

export const MAX_ITEMS_PER_CHANNEL = 5000;

const BCI_WORDS = /brain|neural|neuro|bci\b|bmi\b|eeg|ecog|interface|prosthe|decod|implant|electrophys|cortic/i;

export function parseChannels(raw: unknown): readonly Channel[] {
  const channels = asList(asFields(raw, "channels file")["channels"], "channels file.channels").map((entry, index) => {
    const where = `channels[${index}]`;
    const fields = asFields(entry, where);
    const kind = textField(fields, "kind", where);
    if (kind !== "feed" && kind !== "sitemap" && kind !== "links") {
      throw new DoorError(`${where}.kind`, 'expected "feed", "sitemap" or "links"');
    }
    const url = textField(fields, "url", where);
    if (!/^https:\/\/[^\s/]+\//.test(url)) {
      throw new DoorError(`${where}.url`, "expected an https address");
    }
    return { id: textField(fields, "id", where), kind, url, linkPattern: textOrNullField(fields, "linkPattern", where) } satisfies Channel;
  });
  const ids = new Set<string>();
  for (const channel of channels) {
    if (ids.has(channel.id)) {
      throw new DoorError(`channel ${channel.id}`, "appears twice");
    }
    ids.add(channel.id);
  }
  return channels;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export function expandedUrl(template: string, now: string): string {
  const month = Number(now.slice(5, 7));
  return template.replace("{year}", now.slice(0, 4)).replace("{month}", String(month)).replace("{monthName}", MONTH_NAMES[month - 1] ?? "");
}

function unescaped(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function plain(text: string): string {
  return unescaped(unescaped(text).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function tag(block: string, name: string): string | null {
  const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  return found?.[1] === undefined ? null : plain(found[1]);
}

function feedItems(body: string): ShadowItem[] {
  const blocks = [...body.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map((match) => match[2] ?? "");
  return blocks.flatMap((block) => {
    const atomLink = /<link\b[^>]*\brel="alternate"[^>]*\bhref="([^"]+)"/.exec(block)?.[1] ?? /<link\b[^>]*\bhref="([^"]+)"/.exec(block)?.[1];
    const key = tag(block, "link") ?? (atomLink === undefined ? null : unescaped(atomLink)) ?? tag(block, "guid") ?? tag(block, "id");
    const title = tag(block, "title");
    if (key === null || title === null || key === "") {
      return [];
    }
    return [{ key, title, published: tag(block, "pubDate") ?? tag(block, "published") ?? tag(block, "updated") }];
  });
}

function readable(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function sitemapItems(body: string): ShadowItem[] {
  return [...body.matchAll(/<(?:url|sitemap)>([\s\S]*?)<\/(?:url|sitemap)>/g)].flatMap((match) => {
    const block = match[1] ?? "";
    const key = tag(block, "loc");
    if (key === null) {
      return [];
    }
    const last = key.replace(/\/+$/, "").split("/").at(-1) ?? "";
    const slug = readable(last).replace(/[-_+]+/g, " ");
    return [{ key, title: slug, published: tag(block, "lastmod") }];
  });
}

function linkItems(body: string, pattern: string | null): ShadowItem[] {
  const wanted = pattern === null ? null : new RegExp(pattern);
  return [...body.matchAll(/<a\b[^>]*\bhref="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi)].flatMap((match) => {
    const key = unescaped(match[1] ?? "");
    const title = plain(match[2] ?? "");
    return title === "" || (wanted !== null && !wanted.test(key)) ? [] : [{ key, title, published: null }];
  });
}

export function itemsOf(channel: Channel, body: string): ShadowItem[] {
  const all = channel.kind === "feed" ? feedItems(body) : channel.kind === "sitemap" ? sitemapItems(body) : linkItems(body, channel.linkPattern);
  const seen = new Set<string>();
  return all.filter((item) => (seen.has(item.key) ? false : (seen.add(item.key), true))).slice(0, MAX_ITEMS_PER_CHANNEL);
}

export function looksLikeBci(item: ShadowItem): boolean {
  return BCI_WORDS.test(item.title);
}
