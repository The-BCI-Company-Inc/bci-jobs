import { robotsText } from "../core/files.ts";

export function GET(): Response {
  return new Response(robotsText(), { headers: { "content-type": "text/plain" } });
}
