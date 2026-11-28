import boardsFile from "../../data/board-hosts.json" with { type: "json" };
import { parseBoards, type Board } from "../../src/core/boards.ts";
import { DoorError, asFields, asList } from "../../src/core/door.ts";
import { escapeHtml } from "../../src/core/markup.ts";
import { sitemapEntries } from "./sitemap.ts";
import { type Adapter, type Detail, type Posting } from "./types.ts";

const WORDS = /brain|neuro|\bbci|\beeg|interface|prosthe|decod/i;
const MAX_CANDIDATES = 400;

const BOARDS = parseBoards(boardsFile);

export function boardOf(token: string): Board {
  const found = BOARDS.boards.find((board) => board.token === token);
  if (found === undefined) {
    throw new DoorError(`board ${token}`, "is not in the list of boards");
  }
  return found;
}

export function boardOrigin(token: string): string {
  return new URL(boardOf(token).sitemap).origin;
}

function dayOf(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const found = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return found?.[1] ?? null;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function findPosting(value: unknown, depth: number): Readonly<Record<string, unknown>> | null {
  if (depth > 6 || typeof value !== "object" || value === null) {
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findPosting(item, depth + 1);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }
  const fields = asFields(value, "markup");
  const type = fields["@type"];
  if (type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"))) {
    return fields;
  }
  for (const nested of Object.values(fields)) {
    const found = findPosting(nested, depth + 1);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

function firstOf(value: unknown): unknown {
  return Array.isArray(value) ? asList(value, "list")[0] : value;
}

function placeOf(location: unknown): string | null {
  const first = firstOf(location);
  if (typeof first !== "object" || first === null) {
    return null;
  }
  const address = asFields(first, "jobLocation")["address"];
  if (typeof address !== "object" || address === null || Array.isArray(address)) {
    return null;
  }
  const fields = asFields(address, "address");
  const country = fields["addressCountry"];
  const countryName = typeof country === "object" && country !== null && !Array.isArray(country) ? textOf(asFields(country, "country")["name"]) : textOf(country);
  const parts = [textOf(fields["addressLocality"]), textOf(fields["addressRegion"]), countryName].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

function organisationOf(value: unknown): string | null {
  const first = firstOf(value);
  return typeof first === "object" && first !== null ? textOf(asFields(first, "hiringOrganization")["name"]) : textOf(first);
}

function asHtml(description: string): string {
  return description.includes("<") ? description : description.split(/\n{2,}/).map((paragraph) => `<p>${escapeHtml(paragraph.trim())}</p>`).join("");
}

export function postingIn(body: string): Detail | null {
  for (const match of body.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(match[1] ?? "");
    } catch {
      continue;
    }
    const posting = findPosting(parsed, 0);
    if (posting === null) {
      continue;
    }
    const description = textOf(posting["description"]);
    return {
      title: textOf(posting["title"]),
      employer: organisationOf(posting["hiringOrganization"]),
      place: placeOf(posting["jobLocation"]),
      deadline: dayOf(posting["validThrough"]),
      descriptionHtml: description === null ? null : asHtml(description),
      postedOn: dayOf(posting["datePosted"]),
      pay: null,
    };
  }
  return null;
}

export const jsonld: Adapter = {
  vendor: "jsonld",
  detailRequired: true,
  maxDetails: 30,
  listUrl: (token) => boardOf(token).sitemap,
  parseList(body, token) {
    const board = boardOf(token);
    const pattern = new RegExp(board.jobPath);
    const postings: Posting[] = [];
    for (const entry of sitemapEntries(body)) {
      const path = new URL(entry.address).pathname;
      const found = pattern.exec(path);
      const id = found?.[1];
      const slug = found?.[2];
      if (id === undefined || slug === undefined || !WORDS.test(slug)) {
        continue;
      }
      postings.push({
        sourceId: id,
        title: decodeURIComponent(slug).replace(/[-_+]+/g, " "),
        place: "",
        remote: false,
        postedOn: null,
        employer: null,
        deadline: null,
        changeStamp: entry.lastModified ?? "-",
        applyUrl: entry.address,
        descriptionHtml: null,
        pay: null,
      });
      if (postings.length >= MAX_CANDIDATES) {
        break;
      }
    }
    return postings;
  },
  detailUrl: (_token, posting) => posting.applyUrl,
  parseDetail: postingIn,
};

export function refusedHosts(): readonly string[] {
  return BOARDS.refused.map((refusal) => refusal.host);
}
