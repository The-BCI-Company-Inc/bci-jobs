import { OUT_PREFIX, absoluteUrl, roleAddress } from "./address.ts";
import { isOpen, listedRole, type Role } from "./role.ts";
import { SITE_ORIGIN } from "./site.ts";
import { slicesOf } from "./slices.ts";

export function encodeRoleList(roles: readonly Role[]): string {
  return JSON.stringify(roles.filter(isOpen).map(listedRole));
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function sitemapXml(allRoles: readonly Role[]): string {
  const slices = slicesOf(allRoles);
  const roles = allRoles.filter(isOpen);
  const latest = roles.map((role) => role.updatedAt).sort().at(-1);
  const entries = [
    { path: "/", lastmod: latest },
    ...slices.map((slice) => ({ path: slice.path, lastmod: slice.lastmod })),
    ...roles.map((role) => ({ path: roleAddress(role.slug), lastmod: role.updatedAt })),
  ];
  const lines = entries.map(
    (entry) =>
      `  <url><loc>${escapeXml(absoluteUrl(entry.path))}</loc>${entry.lastmod === undefined ? "" : `<lastmod>${entry.lastmod}</lastmod>`}</url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join("\n")}\n</urlset>\n`;
}

export function robotsText(): string {
  return `User-agent: *\nAllow: /\nDisallow: ${OUT_PREFIX}\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
}
