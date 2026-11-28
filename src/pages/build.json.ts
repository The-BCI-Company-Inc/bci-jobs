import { loadRoles, loadSnapshotKey } from "../data/source.ts";
import { slicesOf } from "../core/slices.ts";

export function GET(): Response {
  const slices = slicesOf(loadRoles()).map((slice) => ({ path: slice.path, count: slice.roles.length, lastmod: slice.lastmod }));
  return new Response(JSON.stringify({ snapshotKey: loadSnapshotKey(), slices }), { headers: { "content-type": "application/json" } });
}
