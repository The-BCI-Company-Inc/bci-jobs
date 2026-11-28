import { SITE_ORIGIN } from "./site.ts";

const slugShape = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const roleAddressShape = /^\/role\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;

export function isSlug(value: string): boolean {
  return slugShape.test(value);
}

export function isRoleAddress(path: string): boolean {
  return roleAddressShape.test(path);
}

export function roleAddress(slug: string): string {
  return `/role/${slug}/`;
}

export function absoluteUrl(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
