import { loadRoles } from "../../data/source.ts";
import { type Role } from "../../core/role.ts";
import { roleMarkdown } from "../../core/surface.ts";

export function getStaticPaths(): { params: { slug: string }; props: { role: Role } }[] {
  return loadRoles().map((role) => ({ params: { slug: role.slug }, props: { role } }));
}

export function GET({ props }: { props: { role: Role } }): Response {
  return new Response(roleMarkdown(props.role), { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
