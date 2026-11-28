import { daysBetween } from "./dates.ts";
import { DoorError, asFields, asList, textField } from "./door.ts";
import { MAX_TEXT_BYTES, plainText, toBlocks, utf8Bytes } from "./html-door.ts";
import { isEmailAddress } from "./mail.ts";
import { escapeHtml } from "./markup.ts";
import { type Block, type Position } from "./role.ts";

export const KINDS = ["Postdoc", "PhD", "Faculty", "Staff"] as const;
export type LabKind = (typeof KINDS)[number];

const POSITION_OF_KIND: Readonly<Record<LabKind, Position>> = { Postdoc: "Postdoc", PhD: "PhD place", Faculty: "Faculty", Staff: "Staff" };

export const MAX_TITLE = 200;
export const MAX_LAB = 120;
export const MAX_APPLY = 300;
export const MAX_EMAIL = 254;
export const MAX_DEADLINE_DAYS = 400;
export const POSTS_PER_ADDRESS_PER_HOUR = 3;
export const POSTS_PER_DOMAIN_PER_DAY = 10;
export const CONFIRM_VALID_MILLISECONDS = 24 * 60 * 60 * 1000;
export const LISTED_DAYS = 90;
export const REMOVE_VALID_MILLISECONDS = 200 * 24 * 60 * 60 * 1000;

export interface Domains {
  readonly names: ReadonlyMap<string, string>;
  readonly applyHosts: readonly string[];
  readonly shorteners: readonly string[];
  readonly freeMail: readonly string[];
}

function pairs(value: unknown, where: string): [string, string][] {
  return asList(value, where).map((entry, index) => {
    const pair = asList(entry, `${where}[${index}]`);
    const domain = pair[0];
    const name = pair[1];
    if (typeof domain !== "string" || typeof name !== "string" || domain === "" || name === "") {
      throw new DoorError(`${where}[${index}]`, "expected a domain and a name");
    }
    return [domain.toLowerCase(), name];
  });
}

function words(value: unknown, where: string): string[] {
  return asList(value, where).map((entry, index) => {
    if (typeof entry !== "string" || entry === "") {
      throw new DoorError(`${where}[${index}]`, "expected a domain");
    }
    return entry.toLowerCase();
  });
}

export function parseDomains(raw: unknown): Domains {
  const file = asFields(raw, "university domains");
  const names = new Map([...pairs(file["universities"], "university domains.universities"), ...pairs(file["owner"], "university domains.owner")]);
  const freeMail = words(file["freeMail"], "university domains.freeMail");
  for (const domain of freeMail) {
    if (names.has(domain)) {
      throw new DoorError(`university domains.${domain}`, "a free mail domain is on the list of universities");
    }
  }
  return { names, applyHosts: words(file["applyHosts"], "university domains.applyHosts"), shorteners: words(file["shorteners"], "university domains.shorteners"), freeMail };
}

export function onDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export interface Institution {
  readonly domain: string;
  readonly name: string;
}

export function institutionOf(domains: Domains, host: string): Institution | null {
  let best: Institution | null = null;
  for (const [domain, name] of domains.names) {
    if (onDomain(host, domain) && (best === null || domain.length > best.domain.length)) {
      best = { domain, name };
    }
  }
  return best;
}

function checkedEmail(domains: Domains, raw: string): { email: string; institution: Institution } {
  const email = raw.trim().toLowerCase();
  if (!isEmailAddress(email) || email.length > MAX_EMAIL || email.split("@").length !== 2) {
    throw new DoorError("email", "Enter your university email address.");
  }
  const host = email.split("@")[1] ?? "";
  if (domains.freeMail.some((domain) => onDomain(host, domain))) {
    throw new DoorError("email", "Use your university email address, not a personal one.");
  }
  const institution = institutionOf(domains, host);
  if (institution === null) {
    throw new DoorError("email", "This address is not at a university we know. Use your university email address.");
  }
  return { email, institution };
}

const LINK_SHAPE = /^https:\/\/([^\s/@?#:]+)(\/\S*)?$/i;

function checkedApply(domains: Domains, institution: Institution, raw: string): string {
  const text = raw.trim();
  if (text.length > MAX_APPLY || text === "") {
    throw new DoorError("apply", "Give a link or an email address to apply, up to 300 characters.");
  }
  if (!text.includes("/") && text.includes("@")) {
    const email = text.toLowerCase();
    const host = email.split("@")[1] ?? "";
    if (!isEmailAddress(email) || email.split("@").length !== 2 || !onDomain(host, institution.domain)) {
      throw new DoorError("apply", `Apply by email only at an address on ${institution.domain}, or give a link.`);
    }
    return `mailto:${email}`;
  }
  const found = LINK_SHAPE.exec(text);
  if (found === null) {
    throw new DoorError("apply", "The apply link must start with https://");
  }
  const host = (found[1] ?? "").toLowerCase();
  if (domains.shorteners.some((domain) => onDomain(host, domain))) {
    throw new DoorError("apply", "A shortened link is not accepted. Give the full link, or an email address at your university.");
  }
  if (!onDomain(host, institution.domain) && !domains.applyHosts.some((domain) => onDomain(host, domain))) {
    throw new DoorError("apply", `The apply link must be on ${institution.domain} or on an applicant system. Otherwise give an email address at your university.`);
  }
  return found[2] === undefined ? `${text}/` : text;
}

function checkedDeadline(raw: unknown, today: string): string | null {
  if (raw === undefined || raw === null || raw === "") {
    return null;
  }
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new DoorError("deadline", "Give the closing date as year-month-day, or leave it empty.");
  }
  const away = daysBetween(today, raw);
  if (Number.isNaN(away) || away < 0 || away > MAX_DEADLINE_DAYS) {
    throw new DoorError("deadline", "The closing date must be today or later, within about a year.");
  }
  return raw;
}

export function blocksFromText(text: string): Block[] {
  const html = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk !== "")
    .map((chunk) => {
      const lines = chunk.split("\n").map((line) => line.trim());
      if (lines.every((line) => /^[-*•]\s+/.test(line))) {
        return `<ul>${lines.map((line) => `<li>${escapeHtml(line.replace(/^[-*•]\s+/, ""))}</li>`).join("")}</ul>`;
      }
      if (lines.length === 1 && /^#{1,3}\s+/.test(chunk)) {
        return `<h2>${escapeHtml(chunk.replace(/^#{1,3}\s+/, ""))}</h2>`;
      }
      return `<p>${lines.map(escapeHtml).join("<br>")}</p>`;
    })
    .join("");
  return toBlocks(html);
}

export interface LabPost {
  readonly title: string;
  readonly kind: LabKind;
  readonly lab: string | null;
  readonly institution: string;
  readonly domain: string;
  readonly deadline: string | null;
  readonly apply: string;
  readonly description: readonly Block[];
}

export interface Submission {
  readonly email: string;
  readonly post: LabPost;
}

function isKind(value: string): value is LabKind {
  return KINDS.some((kind) => kind === value);
}

function plainField(fields: Readonly<Record<string, unknown>>, key: string, limit: number, label: string): string {
  const raw = textField(fields, key, "post");
  const text = plainText(raw.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  if (text === "" || text.length > limit) {
    throw new DoorError(key, `${label} is needed, up to ${limit} characters.`);
  }
  return text;
}

export function parseSubmission(raw: unknown, domains: Domains, today: string): Submission {
  const fields = asFields(raw, "post");
  const { email, institution } = checkedEmail(domains, typeof fields["email"] === "string" ? fields["email"] : "");
  const title = plainField(fields, "title", MAX_TITLE, "The role title");
  const kind = typeof fields["kind"] === "string" ? fields["kind"] : "";
  if (!isKind(kind)) {
    throw new DoorError("kind", "Choose Postdoc, PhD, Faculty or Staff.");
  }
  const lab = typeof fields["lab"] === "string" && fields["lab"].trim() !== "" ? plainField(fields, "lab", MAX_LAB, "The lab") : null;
  const description = typeof fields["description"] === "string" ? fields["description"] : "";
  if (description.trim() === "") {
    throw new DoorError("description", "Paste the description of the role.");
  }
  if (utf8Bytes(description) > MAX_TEXT_BYTES) {
    throw new DoorError("description", "The description is over 28 KB. Shorten it.");
  }
  const blocks = blocksFromText(description);
  if (blocks.length === 0) {
    throw new DoorError("description", "Paste the description of the role.");
  }
  return {
    email,
    post: {
      title,
      kind,
      lab,
      institution: institution.name,
      domain: institution.domain,
      deadline: checkedDeadline(fields["deadline"], today),
      apply: checkedApply(domains, institution, typeof fields["apply"] === "string" ? fields["apply"] : ""),
      description: blocks,
    },
  };
}

export function positionOfKind(kind: LabKind): Position {
  return POSITION_OF_KIND[kind];
}

export function endsOn(listedOn: string, deadline: string | null): string {
  const limit = new Date(Date.parse(`${listedOn}T00:00:00Z`) + LISTED_DAYS * 86_400_000).toISOString().slice(0, 10);
  return deadline !== null && deadline < limit ? deadline : limit;
}

export function plainOf(blocks: readonly Block[]): string {
  return blocks.map((block) => (block.kind === "list" ? block.items.join(" ") : block.text)).join(" ");
}

export function confirmationMail(institution: string, title: string, confirmUrl: string, removeUrl: string): { subject: string; text: string; html: string } {
  const subject = "Confirm your role on BCI.JOBS";
  const text = [
    `Confirm your role on BCI.JOBS`,
    "",
    `"${title}" at ${institution}`,
    "",
    `To put it on bci.jobs, open this link and press Confirm (valid for one day): ${confirmUrl}`,
    "",
    `To take it down at any time, open this link and press the button: ${removeUrl}`,
    "",
    "If you did not ask for this, ignore this email. Nothing is listed until you confirm.",
  ].join("\n");
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px;font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111;background:#fff"><div style="max-width:560px;margin:0 auto"><h1 style="font-size:20px;margin:0 0 16px">Confirm your role on BCI.JOBS</h1><p><b>${escapeHtml(title)}</b><br>${escapeHtml(institution)}</p><p><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;text-decoration:none;border-radius:6px">Open the confirmation page</a></p><p>To take the role down at any time: <a href="${escapeHtml(removeUrl)}">open the removal page</a>.</p><p style="font-size:13px;color:#555">If you did not ask for this, ignore this email. Nothing is listed until you confirm, and the confirmation link stops working after one day.</p></div></body></html>`;
  return { subject, text, html };
}
