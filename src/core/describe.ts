import { type Block } from "./role.ts";

export type BodyBlock = Exclude<Block, { readonly kind: "heading" }>;

export interface DescriptionRow {
  readonly heading: string | null;
  readonly body: readonly BodyBlock[];
}

export function describedRows(blocks: readonly Block[]): readonly DescriptionRow[] | null {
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
