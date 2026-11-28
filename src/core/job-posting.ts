import { escapeHtml } from "./markup.ts";
import { parsePlaces, type Country, type PlaceAddress } from "./places.ts";
import { isOpen, type Block, type Role } from "./role.ts";

export function descriptionHtml(blocks: readonly Block[]): string {
  return blocks
    .map((block) => {
      switch (block.kind) {
        case "heading":
          return `<h3>${escapeHtml(block.text)}</h3>`;
        case "paragraph":
          return `<p>${escapeHtml(block.text)}</p>`;
        case "list":
          return `<ul>${block.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
      }
    })
    .join("");
}

interface PostalAddress {
  readonly "@type": "PostalAddress";
  readonly addressLocality?: string;
  readonly addressRegion?: string;
  readonly addressCountry: string;
}

function postalAddress(address: PlaceAddress): PostalAddress {
  return {
    "@type": "PostalAddress",
    ...(address.locality === null ? {} : { addressLocality: address.locality }),
    ...(address.region === null ? {} : { addressRegion: address.region }),
    addressCountry: address.country.code,
  };
}

type Where =
  | { readonly kind: "places"; readonly addresses: readonly PlaceAddress[] }
  | { readonly kind: "remote"; readonly countries: readonly Country[] };

function whereOf(role: Role): Where | null {
  const parsed = role.places.flatMap((place) => parsePlaces(place));
  if (parsed.length === 0 || parsed.some((place) => place.kind === "unknown")) {
    return null;
  }
  const addresses = parsed.flatMap((place) => (place.kind === "address" ? [place.address] : []));
  if (addresses.length > 0) {
    const unique = addresses.filter((address, index) => addresses.findIndex((other) => JSON.stringify(other) === JSON.stringify(address)) === index);
    return { kind: "places", addresses: unique };
  }
  const remote = parsed.flatMap((place) => (place.kind === "remote" ? [place.country] : []));
  const countries = remote.flatMap((country) => (country === null ? [] : [country]));
  if (countries.length === 0 || countries.length !== remote.length) {
    return null;
  }
  const unique = countries.filter((country, index) => countries.findIndex((other) => other.code === country.code) === index);
  return { kind: "remote", countries: unique };
}

export interface JobPosting {
  readonly "@context": "https://schema.org";
  readonly "@type": "JobPosting";
  readonly title: string;
  readonly description: string;
  readonly datePosted: string;
  readonly validThrough?: string;
  readonly hiringOrganization: { readonly "@type": "Organization"; readonly name: string };
  readonly directApply: false;
  readonly jobLocation?: readonly { readonly "@type": "Place"; readonly address: PostalAddress }[];
  readonly jobLocationType?: "TELECOMMUTE";
  readonly applicantLocationRequirements?: readonly { readonly "@type": "Country"; readonly name: string }[];
}

export function jobPosting(role: Role): JobPosting | null {
  if (!isOpen(role) || role.drawn || role.description.length === 0 || role.title.trim() === "") {
    return null;
  }
  const where = whereOf(role);
  if (where === null) {
    return null;
  }
  return {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: role.title,
    description: descriptionHtml(role.description),
    datePosted: role.listedOn,
    ...(role.deadline === null ? {} : { validThrough: role.deadline }),
    hiringOrganization: { "@type": "Organization", name: role.employer },
    directApply: false,
    ...(where.kind === "places"
      ? { jobLocation: where.addresses.map((address) => ({ "@type": "Place" as const, address: postalAddress(address) })) }
      : { jobLocationType: "TELECOMMUTE" as const, applicantLocationRequirements: where.countries.map((country) => ({ "@type": "Country" as const, name: country.code })) }),
  };
}

export function jobPostingJson(role: Role): string | null {
  const posting = jobPosting(role);
  if (posting === null) {
    return null;
  }
  return JSON.stringify(posting).replace(/[<>&]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
