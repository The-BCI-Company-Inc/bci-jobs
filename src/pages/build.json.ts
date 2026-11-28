import { loadSnapshotKey } from "../data/source.ts";

export function GET(): Response {
  return new Response(JSON.stringify({ snapshotKey: loadSnapshotKey() }), { headers: { "content-type": "application/json" } });
}
