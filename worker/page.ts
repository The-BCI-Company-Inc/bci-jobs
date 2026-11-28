import { absoluteUrl } from "../src/core/address.ts";
import { escapeHtml } from "../src/core/markup.ts";

export const PAGE_TEMPLATE_PATH = "/mail/";

export interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export async function renderPage(assets: AssetFetcher, status: number, heading: string, bodyHtml: string): Promise<Response> {
  const headers = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" };
  const bare = `<!doctype html><title>${escapeHtml(heading)}</title><h1>${escapeHtml(heading)}</h1>${bodyHtml}`;
  try {
    const template = await assets.fetch(new Request(absoluteUrl(PAGE_TEMPLATE_PATH)));
    if (template.status === 200) {
      const html = (await template.text()).replace("__HEADING__", () => escapeHtml(heading)).replace("__BODY__", () => bodyHtml);
      return new Response(html, { status, headers });
    }
  } catch {
    return new Response(bare, { status, headers });
  }
  return new Response(bare, { status, headers });
}
