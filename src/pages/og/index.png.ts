import { readInterFiles } from "../../data/files.ts";
import { LIST_TITLE } from "../../core/site.ts";
import { renderLinkImage } from "../../site/link-image.ts";

export async function GET(): Promise<Response> {
  const png = await renderLinkImage(readInterFiles(), { above: null, title: LIST_TITLE, below: null });
  return new Response(png, { headers: { "content-type": "image/png" } });
}
