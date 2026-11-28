export type DescriptionBlock =
  | { readonly kind: "heading"; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly string[] };

function clean(line: string): string {
  return line.replace(/\t/g, " ").replace(/\p{Cc}/gu, "").trim();
}

export function parseDescription(text: string): DescriptionBlock[] {
  const blocks: DescriptionBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  const flush = (): void => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
      paragraph = [];
    }
    if (list.length > 0) {
      blocks.push({ kind: "list", items: list });
      list = [];
    }
  };
  for (const raw of text.split("\n")) {
    const line = clean(raw);
    if (line === "") {
      flush();
    } else if (line.startsWith("## ")) {
      flush();
      blocks.push({ kind: "heading", text: line.slice(3).trim() });
    } else if (line.startsWith("- ")) {
      if (paragraph.length > 0) {
        flush();
      }
      list.push(line.slice(2).trim());
    } else {
      if (list.length > 0) {
        flush();
      }
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

export type BodyBlock = Exclude<DescriptionBlock, { readonly kind: "heading" }>;

export interface DescriptionRow {
  readonly heading: string | null;
  readonly body: readonly BodyBlock[];
}

export function describedRows(blocks: readonly DescriptionBlock[]): readonly DescriptionRow[] | null {
  if (!blocks.some((block) => block.kind === "heading")) {
    return null;
  }
  const rows: DescriptionRow[] = [];
  let heading: string | null = null;
  let body: BodyBlock[] = [];
  const close = (): void => {
    if (heading !== null || body.length > 0) {
      rows.push({ heading, body });
    }
  };
  for (const block of blocks) {
    if (block.kind === "heading") {
      close();
      heading = block.text;
      body = [];
    } else {
      body.push(block);
    }
  }
  close();
  return rows;
}
