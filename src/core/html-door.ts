import { DoorError } from "./door.ts";
import { MAX_BLOCKS } from "./parse.ts";
import { type Block } from "./role.ts";

export const MAX_TEXT_BYTES = 22 * 1024;
export const MAX_HTML_CHARACTERS = 6 * 1024 * 1024;
const MAX_HEADING_CHARACTERS = 120;
const ELLIPSIS = "…";

type Token =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "open"; readonly name: string; readonly attributes: ReadonlyMap<string, string>; readonly selfClosing: boolean }
  | { readonly type: "close"; readonly name: string };

const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
  ["ndash", "–"],
  ["mdash", "—"],
  ["hellip", "…"],
  ["lsquo", "‘"],
  ["rsquo", "’"],
  ["ldquo", "“"],
  ["rdquo", "”"],
  ["bull", "•"],
  ["middot", "·"],
  ["copy", "©"],
  ["reg", "®"],
  ["trade", "™"],
  ["euro", "€"],
  ["pound", "£"],
  ["deg", "°"],
  ["times", "×"],
  ["shy", ""],
  ["zwj", ""],
  ["zwnj", ""],
]);

const VOID_ELEMENTS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const CONTENT_DROPPED_ELEMENTS = new Set(["script", "style", "noscript", "template", "textarea", "title", "iframe", "object", "svg", "math"]);
const BLOCK_ELEMENTS = new Set([
  "p", "div", "section", "article", "aside", "header", "footer", "main", "nav", "blockquote", "pre", "table", "thead", "tbody", "tr", "td", "th",
  "dl", "dt", "dd", "figure", "figcaption", "address", "fieldset", "form", "details", "summary", "hr", "br",
]);
const HEADING_ELEMENTS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const LIST_ELEMENTS = new Set(["ul", "ol"]);

const INVISIBLE_CHARACTERS = /[\u00AD\u061C\u180E\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/gu;
const CONTROL_CHARACTERS = /\p{Cc}/gu;
const SPACE_CHARACTERS = /[\p{Zs}\t\n\r\f\v]+/gu;
const BARE_ADDRESS = /^(?:https?:\/\/|www\.)\S+$/i;

function decodeOnce(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      const usable = Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
      return usable ? String.fromCodePoint(code) : "";
    }
    return NAMED_ENTITIES.get(body.toLowerCase()) ?? whole;
  });
}

function decodeEntities(text: string): string {
  let current = text;
  for (let round = 0; round < 4; round += 1) {
    const next = decodeOnce(current);
    if (next === current) {
      return next;
    }
    current = next;
  }
  return current;
}

export function plainText(raw: string): string {
  return decodeEntities(raw).replace(INVISIBLE_CHARACTERS, "").replace(SPACE_CHARACTERS, " ").replace(CONTROL_CHARACTERS, "");
}

function tidy(text: string): string {
  return text.replace(SPACE_CHARACTERS, " ").trim();
}

export function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function cutToBytes(text: string, allowed: number): string {
  let bytes = 0;
  let kept = "";
  for (const character of text) {
    const size = utf8Bytes(character);
    if (bytes + size > allowed) {
      break;
    }
    bytes += size;
    kept += character;
  }
  return kept;
}

function parseAttributes(source: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of source.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const name = (match[1] ?? "").toLowerCase();
    if (!attributes.has(name)) {
      attributes.set(name, match[2] ?? match[3] ?? match[4] ?? "");
    }
  }
  return attributes;
}

function endOfTag(html: string, from: number): number {
  let quote = "";
  for (let index = from; index < html.length; index += 1) {
    const character = html[index];
    if (quote !== "") {
      if (character === quote) {
        quote = "";
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index;
    }
  }
  return -1;
}

function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  let position = 0;
  while (position < html.length) {
    const open = html.indexOf("<", position);
    if (open === -1) {
      tokens.push({ type: "text", text: html.slice(position) });
      break;
    }
    if (open > position) {
      tokens.push({ type: "text", text: html.slice(position, open) });
    }
    position = open;
    const next = html[position + 1] ?? "";
    if (html.startsWith("<!--", position)) {
      const end = html.indexOf("-->", position + 4);
      position = end === -1 ? html.length : end + 3;
    } else if (next === "!" || next === "?") {
      const end = html.indexOf(">", position);
      position = end === -1 ? html.length : end + 1;
    } else if (/[a-z]/i.test(next)) {
      const name = (/^[a-z][a-z0-9:-]*/i.exec(html.slice(position + 1, position + 40))?.[0] ?? "").toLowerCase();
      const end = endOfTag(html, position + 1 + name.length);
      if (end === -1) {
        position = html.length;
      } else {
        const body = html.slice(position + 1 + name.length, end);
        tokens.push({ type: "open", name, attributes: parseAttributes(body), selfClosing: body.trimEnd().endsWith("/") });
        position = end + 1;
        if (CONTENT_DROPPED_ELEMENTS.has(name) && !body.trimEnd().endsWith("/")) {
          const closer = new RegExp(`</${name}[\\s>/]`, "gi");
          closer.lastIndex = position;
          const found = closer.exec(html);
          position = found === null ? html.length : found.index;
        }
      }
    } else if (next === "/" && /[a-z]/i.test(html[position + 2] ?? "")) {
      const end = html.indexOf(">", position);
      const name = (/^[a-z][a-z0-9:-]*/i.exec(html.slice(position + 2, position + 40))?.[0] ?? "").toLowerCase();
      tokens.push({ type: "close", name });
      position = end === -1 ? html.length : end + 1;
    } else {
      tokens.push({ type: "text", text: "<" });
      position += 1;
    }
  }
  return tokens;
}

function isHidden(attributes: ReadonlyMap<string, string>): boolean {
  const style = attributes.get("style") ?? "";
  return attributes.has("hidden") || attributes.get("aria-hidden")?.toLowerCase() === "true" || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(style);
}

function isBold(name: string, attributes: ReadonlyMap<string, string>): boolean {
  return name === "b" || name === "strong" || /font-weight\s*:\s*(?:bold|[6-9]00)/i.test(attributes.get("style") ?? "");
}

interface OpenElement {
  readonly name: string;
  readonly active: boolean;
  readonly hidden: boolean;
  readonly bold: boolean;
  readonly link: boolean;
}

interface Segment {
  readonly text: string;
  readonly bold: boolean;
}

function blockBytes(block: Block): number {
  return block.kind === "list" ? block.items.reduce((sum, item) => sum + utf8Bytes(item), 0) : utf8Bytes(block.text);
}

export function withinTextCap(blocks: readonly Block[]): Block[] {
  const kept: Block[] = [];
  let remaining = MAX_TEXT_BYTES;
  for (const block of blocks) {
    const bytes = blockBytes(block);
    if (bytes > remaining) {
      break;
    }
    remaining -= bytes;
    kept.push(block);
  }
  return kept;
}

export function toBlocks(html: string): Block[] {
  if (html.length > MAX_HTML_CHARACTERS) {
    throw new DoorError("description", `${html.length} characters; over the ${MAX_HTML_CHARACTERS} character cap, so the source is refused before parsing`);
  }
  const source = !html.includes("<") && /&lt;/i.test(html) ? decodeOnce(html) : html;
  const blocks: Block[] = [];
  const stack: OpenElement[] = [];
  let hiddenDepth = 0;
  let boldDepth = 0;
  let linkDepth = 0;
  let listDepth = 0;
  let run: Segment[] = [];
  let itemParts: string[] | null = null;
  let listItems: string[] = [];
  let remainingBytes = MAX_TEXT_BYTES;
  const seen = { anyText: false, textOutsideLinks: false };

  const fit = (text: string): string | null => {
    if (blocks.length >= MAX_BLOCKS || remainingBytes <= 0) {
      return null;
    }
    const bytes = utf8Bytes(text);
    if (bytes <= remainingBytes) {
      remainingBytes -= bytes;
      return text;
    }
    const room = remainingBytes - utf8Bytes(ELLIPSIS);
    remainingBytes = 0;
    const cut = room > 0 ? cutToBytes(text, room) : "";
    const atWord = cut.lastIndexOf(" ");
    const kept = tidy(atWord > 0 ? cut.slice(0, atWord) : cut);
    return kept === "" ? null : `${kept}${ELLIPSIS}`;
  };

  const flushRun = (asHeading: boolean): void => {
    const segments = run;
    run = [];
    const text = tidy(segments.map((segment) => segment.text).join(""));
    if (text === "") {
      return;
    }
    const allBold = segments.every((segment) => segment.bold || tidy(segment.text) === "");
    const headingText = tidy(text.replace(/[:：]+$/u, ""));
    if ((asHeading || (allBold && text.length <= MAX_HEADING_CHARACTERS)) && headingText !== "") {
      const fitted = fit(headingText);
      if (fitted !== null) {
        blocks.push({ kind: "heading", text: fitted });
      }
      return;
    }
    const fitted = fit(text);
    if (fitted !== null) {
      blocks.push({ kind: "paragraph", text: fitted });
    }
  };

  const flushItem = (): void => {
    const parts = itemParts;
    itemParts = null;
    if (parts === null) {
      return;
    }
    const text = tidy(parts.join(" "));
    if (text === "") {
      return;
    }
    const fitted = fit(text);
    if (fitted !== null) {
      listItems.push(fitted);
    }
  };

  const flushList = (): void => {
    if (listItems.length > 0) {
      blocks.push({ kind: "list", items: listItems });
    }
    listItems = [];
  };

  const addText = (raw: string): void => {
    const text = plainText(raw);
    if (tidy(text) === "") {
      if (text !== "") {
        if (itemParts !== null) {
          itemParts.push(" ");
        } else if (listDepth === 0) {
          run.push({ text: " ", bold: false });
        }
      }
      return;
    }
    seen.anyText = true;
    if (linkDepth === 0) {
      seen.textOutsideLinks = true;
    }
    if (itemParts !== null) {
      itemParts.push(text);
    } else if (listDepth === 0) {
      run.push({ text, bold: boldDepth > 0 });
    }
  };

  const closeElement = (element: OpenElement): void => {
    if (element.hidden) {
      hiddenDepth -= 1;
    }
    if (element.bold) {
      boldDepth -= 1;
    }
    if (element.link) {
      linkDepth -= 1;
    }
    if (!element.active) {
      return;
    }
    if (HEADING_ELEMENTS.has(element.name)) {
      flushRun(true);
    } else if (element.name === "li") {
      flushItem();
    } else if (LIST_ELEMENTS.has(element.name)) {
      flushItem();
      listDepth -= 1;
      if (listDepth === 0) {
        flushList();
      }
    } else if (BLOCK_ELEMENTS.has(element.name)) {
      flushRun(false);
    }
  };

  for (const token of tokenize(source)) {
    if (token.type === "text") {
      if (hiddenDepth === 0) {
        addText(token.text);
      }
    } else if (token.type === "open") {
      const visible = hiddenDepth === 0 && !isHidden(token.attributes);
      if (VOID_ELEMENTS.has(token.name) || token.selfClosing) {
        if (visible && BLOCK_ELEMENTS.has(token.name)) {
          flushRun(false);
        }
      } else {
        if (visible) {
          if (HEADING_ELEMENTS.has(token.name) || BLOCK_ELEMENTS.has(token.name)) {
            flushRun(false);
          } else if (LIST_ELEMENTS.has(token.name)) {
            flushRun(false);
            flushItem();
            listDepth += 1;
          } else if (token.name === "li" && listDepth > 0) {
            flushItem();
            itemParts = [];
          }
        }
        const hidden = !visible && hiddenDepth === 0;
        const bold = visible && isBold(token.name, token.attributes);
        const link = visible && token.name === "a";
        hiddenDepth += hidden ? 1 : 0;
        boldDepth += bold ? 1 : 0;
        linkDepth += link ? 1 : 0;
        stack.push({ name: token.name, active: visible, hidden, bold, link });
      }
    } else {
      const index = stack.map((element) => element.name).lastIndexOf(token.name);
      if (index !== -1) {
        while (stack.length > index) {
          const element = stack.pop();
          if (element !== undefined) {
            closeElement(element);
          }
        }
      }
    }
  }
  while (stack.length > 0) {
    const element = stack.pop();
    if (element !== undefined) {
      closeElement(element);
    }
  }
  flushRun(false);
  flushItem();
  flushList();

  const onlyALink = !seen.anyText || !seen.textOutsideLinks || (blocks.length === 1 && blocks.every((block) => block.kind === "paragraph" && BARE_ADDRESS.test(block.text)));
  return onlyALink ? [] : blocks;
}
