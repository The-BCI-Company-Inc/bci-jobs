import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { SITE_NAME } from "../core/site.ts";

export interface LinkImageFonts {
  readonly regular: Uint8Array;
  readonly semibold: Uint8Array;
}

export interface LinkImageText {
  readonly above: string | null;
  readonly title: string;
  readonly below: string | null;
}

export const LINK_IMAGE_WIDTH = 1200;
export const LINK_IMAGE_HEIGHT = 630;

interface Node {
  readonly type: string;
  readonly props: { readonly style: Readonly<Record<string, string | number>>; readonly children: string | readonly Node[] };
}

function box(style: Readonly<Record<string, string | number>>, children: string | readonly Node[]): Node {
  return { type: "div", props: { style: { display: "flex", ...style }, children } };
}

function titleSize(title: string): number {
  return title.length > 70 ? 56 : title.length > 40 ? 68 : 84;
}

export function linkImageNode(text: LinkImageText): Node {
  const middle: Node[] = [];
  if (text.above !== null) {
    middle.push(box({ fontSize: 26, fontWeight: 400, letterSpacing: 3, textTransform: "uppercase", color: "#6b6b6b", marginBottom: 28 }, text.above));
  }
  middle.push(
    box({ fontSize: titleSize(text.title), fontWeight: 600, letterSpacing: -2, lineHeight: 1.08, textAlign: "center", justifyContent: "center", maxWidth: 1000 }, text.title),
  );
  if (text.below !== null) {
    middle.push(box({ fontSize: 34, fontWeight: 400, color: "#6b6b6b", marginTop: 30 }, text.below));
  }
  return box({ width: LINK_IMAGE_WIDTH, height: LINK_IMAGE_HEIGHT, backgroundColor: "#ffffff", color: "#0a0a0a", flexDirection: "column", alignItems: "center", justifyContent: "space-between", fontFamily: "Inter", padding: "0 0 64px 0" }, [
    box({ flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", marginTop: 40 }, middle),
    box({ fontSize: 24, fontWeight: 600, letterSpacing: 5 }, SITE_NAME),
  ]);
}

export async function renderLinkImage(fonts: LinkImageFonts, text: LinkImageText): Promise<Uint8Array<ArrayBuffer>> {
  const svg = await satori(linkImageNode(text), {
    width: LINK_IMAGE_WIDTH,
    height: LINK_IMAGE_HEIGHT,
    fonts: [
      { name: "Inter", data: Buffer.from(fonts.regular), weight: 400, style: "normal" },
      { name: "Inter", data: Buffer.from(fonts.semibold), weight: 600, style: "normal" },
    ],
  });
  return new Uint8Array(new Resvg(svg, { fitTo: { mode: "width", value: LINK_IMAGE_WIDTH } }).render().asPng());
}
