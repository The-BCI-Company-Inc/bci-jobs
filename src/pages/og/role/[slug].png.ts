import { readInterFiles } from "../../../data/files.ts";
import { loadRoles } from "../../../data/source.ts";
import { placeText } from "../../../core/places.ts";
import { listedRole, type Role } from "../../../core/role.ts";
import { renderLinkImage } from "../../../site/link-image.ts";

export function getStaticPaths(): { params: { slug: string }; props: Props }[] {
  return loadRoles().map((role) => ({ params: { slug: role.slug }, props: { role } }));
}

interface Props {
  readonly role: Role;
}

export async function GET({ props }: { props: Props }): Promise<Response> {
  const { role } = props;
  const eyebrow = role.lab === null ? role.employer : `${role.employer} · ${role.lab}`;
  const png = await renderLinkImage(readInterFiles(), { above: eyebrow, title: role.title, below: placeText(listedRole(role)) });
  return new Response(png, { headers: { "content-type": "image/png" } });
}
