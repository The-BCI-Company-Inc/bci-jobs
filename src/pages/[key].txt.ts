import { INDEXNOW_KEY } from "../core/site.ts";

export function getStaticPaths(): { params: { key: string } }[] {
  return [{ params: { key: INDEXNOW_KEY } }];
}

export function GET(): Response {
  return new Response(INDEXNOW_KEY, { headers: { "content-type": "text/plain" } });
}
