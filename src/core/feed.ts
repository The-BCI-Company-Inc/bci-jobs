export function unescaped(text: string): string {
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

export function plain(text: string): string {
  return unescaped(unescaped(text).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function inner(block: string, name: string): string | null {
  const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  return found?.[1] ?? null;
}

export function tag(block: string, name: string): string | null {
  const text = inner(block, name);
  return text === null ? null : plain(text);
}

export interface FeedEntry {
  readonly id: string | null;
  readonly link: string | null;
  readonly title: string | null;
  readonly published: string | null;
  readonly updated: string | null;
  readonly html: string | null;
}

function htmlOf(block: string): string | null {
  for (const name of ["content:encoded", "content", "summary", "description"]) {
    const raw = inner(block, name);
    if (raw === null || raw.trim() === "") {
      continue;
    }
    const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(raw);
    if (cdata?.[1] !== undefined) {
      return cdata[1];
    }
    return raw.includes("<") ? raw : unescaped(raw);
  }
  return null;
}

export function feedEntries(body: string): FeedEntry[] {
  return [...body.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map((match) => {
    const block = match[2] ?? "";
    const atomLink = /<link\b[^>]*\brel="alternate"[^>]*\bhref="([^"]+)"/.exec(block)?.[1] ?? /<link\b[^>]*\bhref="([^"]+)"/.exec(block)?.[1];
    return {
      id: tag(block, "guid") ?? tag(block, "id"),
      link: tag(block, "link") ?? (atomLink === undefined ? null : unescaped(atomLink)),
      title: tag(block, "title"),
      published: tag(block, "pubDate") ?? tag(block, "published"),
      updated: tag(block, "updated"),
      html: htmlOf(block),
    };
  });
}
