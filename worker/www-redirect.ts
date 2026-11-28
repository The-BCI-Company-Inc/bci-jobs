import { SITE_ORIGIN } from "../src/core/site.ts";

export const WWW_HOST = `www.${new URL(SITE_ORIGIN).host}`;

export function wwwRedirect(request: Request): Response {
  const url = new URL(request.url);
  if (url.hostname !== WWW_HOST) {
    return new Response("This address is not served.", { status: 404 });
  }
  const target = new URL(`${url.pathname}${url.search}`, SITE_ORIGIN);
  return new Response(null, { status: 301, headers: { location: target.href, "cache-control": "public, max-age=86400" } });
}
