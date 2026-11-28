import { absoluteUrl, roleAddress } from "./address.ts";
import { formatShortDate } from "./dates.ts";
import { placeText } from "./places.ts";
import { type Block, listedRole, NOT_STATED, type Role } from "./role.ts";
import { LIST_DESCRIPTION, LIST_TITLE, MAINTAINER_ADDRESS, MAINTAINER_NAME, SITE_NAME, SITE_ORIGIN } from "./site.ts";

export const DATASET_LICENSE = "CC BY 4.0";
export const DATASET_LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/";
export const DATASET_PATHS = { roles: "/data/roles.json", events: "/data/events.jsonl", labs: "/data/labs.csv", license: "/data/LICENSE.txt" } as const;

export function roleJsonPath(slug: string): string {
  return `/role/${slug}.json`;
}

export function roleMarkdownPath(slug: string): string {
  return `/role/${slug}.md`;
}

export function roleRecord(role: Role): Record<string, unknown> {
  return {
    id: role.id,
    url: absoluteUrl(roleAddress(role.slug)),
    markdown: absoluteUrl(roleMarkdownPath(role.slug)),
    title: role.title,
    employer: role.employer,
    lab: role.lab,
    places: role.places,
    remote: role.remote,
    function: role.fn,
    level: role.level,
    modality: role.modality,
    modalityBasis: role.modalityBasis,
    pay: role.pay,
    listedOn: role.listedOn,
    updatedAt: role.updatedAt,
    confirmedOpenAt: role.confirmedOpenAt,
    closedOn: role.closedOn,
    applyUrl: role.applyUrl,
    description: role.description,
  };
}

export function roleJson(role: Role): string {
  return `${JSON.stringify(roleRecord(role), null, 2)}\n`;
}

function escapeMarkdown(text: string): string {
  return text.replace(/([\\`*_{}[\]<>#|~])/g, "\\$1").replace(/^(\s*)([-+]|\d+\.)(\s)/, "$1\\$2$3");
}

function blockMarkdown(block: Block): string {
  if (block.kind === "heading") {
    return `### ${escapeMarkdown(block.text)}`;
  }
  if (block.kind === "paragraph") {
    return escapeMarkdown(block.text);
  }
  return block.items.map((item) => `- ${escapeMarkdown(item)}`).join("\n");
}

export function roleMarkdown(role: Role): string {
  const facts = [
    ["Employer", role.employer],
    ["Where", placeText(listedRole(role))],
    ["Function", role.fn],
    ["Level", role.level],
    ["Modality", role.modality],
    ["Pay", role.pay ?? NOT_STATED],
    ["Listed", formatShortDate(role.listedOn)],
    ["Status", role.closedOn === null ? "Open" : `Closed ${formatShortDate(role.closedOn)}`],
  ].map(([label, value]) => `- ${label}: ${escapeMarkdown(value ?? "")}`);
  const apply = role.closedOn === null ? [`[Apply at the employer](${role.applyUrl})`] : [];
  const description = role.description.length === 0 ? [] : ["## Description", ...role.description.map(blockMarkdown)];
  return [`# ${escapeMarkdown(role.title)}`, "", ...facts, "", ...apply, "", ...description, "", `Source: ${absoluteUrl(roleAddress(role.slug))}`].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd().concat("\n");
}

export function licenseText(): string {
  return [
    `${SITE_NAME} open data`,
    "",
    `The roles and events files in /data/ are published under ${DATASET_LICENSE} (${DATASET_LICENSE_URL}). Credit: ${SITE_NAME}, ${SITE_ORIGIN}.`,
    "The facts (organisation, title, place, tags, dates, status) are ours to share under that licence. The text of a description is the employer's own words, copied from its public job board; it stays the employer's.",
    "A role's closed date is the day the employer's board stopped listing it.",
  ].join("\n").concat("\n");
}

export function llmsText(): string {
  return [
    `# ${SITE_NAME}`,
    "",
    `> ${LIST_TITLE}. ${LIST_DESCRIPTION}`,
    "",
    "Open roles are collected every thirty minutes from employers' own public job boards. Each role has an address of its own, a JSON record and a markdown twin.",
    "",
    "## Start here",
    "",
    `- [All open roles, compact list](${absoluteUrl("/roles.json")}): id, slug, title, employer, places, tags, listed date`,
    `- [Sitemap](${absoluteUrl("/sitemap.xml")}): every role page with its true last-change time`,
    `- A role page is ${absoluteUrl("/role/<slug>/")}; its JSON is ${absoluteUrl("/role/<slug>.json")} and its markdown is ${absoluteUrl("/role/<slug>.md")}`,
    "",
    "## Open data",
    "",
    `- [Roles, open and recently closed, with full text](${absoluteUrl(DATASET_PATHS.roles)}): rebuilt nightly`,
    `- [Events, one JSON line each](${absoluteUrl(DATASET_PATHS.events)}): when each role was first seen, changed, closed or reopened`,
    `- [Labs](${absoluteUrl(DATASET_PATHS.labs)}): research groups in brain-computer interfaces, found from published papers and public grants, refreshed weekly`,
    `- [Licence](${absoluteUrl(DATASET_PATHS.license)}): ${DATASET_LICENSE}`,
    "",
    "## Notes",
    "",
    "- Apply at the employer: every role's applyUrl is the employer's own page.",
    "- A closed role keeps its address and answers 410.",
    `- Maintained by ${MAINTAINER_NAME} (${MAINTAINER_ADDRESS}).`,
  ].join("\n").concat("\n");
}
