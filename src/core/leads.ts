import { DoorError, asFields, asList, textField } from "./door.ts";
import { unescaped } from "./feed.ts";
import { plainText } from "./html-door.ts";
import { type Domains, institutionOf, onDomain } from "./lab-post.ts";

export interface LeadList {
  readonly id: string;
  readonly kind: "hyperkitty" | "pipermail";
  readonly url: string;
  readonly origin: string;
  readonly indexBase: string;
}

export function parseLeadLists(raw: unknown): readonly LeadList[] {
  const lists = asList(asFields(raw, "lead lists file")["lists"], "lead lists file.lists").map((entry, index): LeadList => {
    const where = `lists[${index}]`;
    const fields = asFields(entry, where);
    const kind = textField(fields, "kind", where);
    if (kind !== "hyperkitty" && kind !== "pipermail") {
      throw new DoorError(`${where}.kind`, 'expected "hyperkitty" or "pipermail"');
    }
    const url = textField(fields, "url", where);
    const origin = textField(fields, "origin", where);
    if (!/^https:\/\/[^\s/]+\//.test(url) || !/^https:\/\/[^\s/]+$/.test(origin)) {
      throw new DoorError(where, "expected an https list address and an https origin without a path");
    }
    return { id: textField(fields, "id", where), kind, url, origin, indexBase: textField(fields, "indexBase", where) };
  });
  const seen = new Set<string>();
  for (const list of lists) {
    if (seen.has(list.id)) {
      throw new DoorError(`list ${list.id}`, "appears twice");
    }
    seen.add(list.id);
  }
  return lists;
}

export interface ListItem {
  readonly key: string;
  readonly title: string;
  readonly address: string;
  readonly day: string | null;
  readonly body: string | null;
}

const MONTHS: Readonly<Record<string, string>> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

export function hyperkittyDay(text: string): string | null {
  const found = /^([A-Za-z]+)\.?\s+(\d{1,2}),\s+(\d{4})/.exec(text.trim());
  const month = MONTHS[(found?.[1] ?? "").slice(0, 3).toLowerCase()];
  return found === null || month === undefined ? null : `${found[3]}-${month}-${(found[2] ?? "").padStart(2, "0")}`;
}

export function pipermailDay(text: string): string | null {
  const found = /^\w{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+[\d:]+\s+\w+\s+(\d{4})/.exec(text.trim());
  const month = MONTHS[(found?.[1] ?? "").toLowerCase()];
  return found === null || month === undefined ? null : `${found[3]}-${month}-${(found[2] ?? "").padStart(2, "0")}`;
}

function squeeze(text: string): string {
  return unescaped(text).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

export function parseHyperkittyMonth(html: string): ListItem[] {
  return html
    .split('<div class="thread">')
    .slice(1)
    .flatMap((part) => {
      const head = /href="(\/hyperkitty\/list\/[^"]+\/thread\/([A-Z0-9]+)\/)"\s+class="thread-title">([\s\S]*?)<\/a>/.exec(part);
      if (head === null) {
        return [];
      }
      const date = /class="thread-date[^"]*"\s+title="([^"]+)"/.exec(part);
      const preview = /class="expander collapsed"[^>]*>([\s\S]*?)<\/span>/.exec(part);
      return [{ key: head[2] ?? "", title: squeeze(head[3] ?? ""), address: head[1] ?? "", day: date === null ? null : hyperkittyDay(date[1] ?? ""), body: preview === null ? null : unescaped(preview[1] ?? "").trim() }];
    });
}

export function parsePipermailIndex(html: string): ListItem[] {
  return [...html.matchAll(/<LI><A HREF="(\d+)\.html">([\s\S]*?)<\/A>/gi)].map((match) => ({ key: match[1] ?? "", title: squeeze(match[2] ?? ""), address: `${match[1] ?? ""}.html`, day: null, body: null }));
}

export interface Message {
  readonly title: string;
  readonly day: string | null;
  readonly body: string;
}

export function parsePipermailMessage(html: string): Message {
  const title = /<TITLE>([\s\S]*?)<\/TITLE>/i.exec(html);
  const date = /<I>(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\w+\s+\d{4})<\/I>/.exec(html);
  const pre = /<PRE>([\s\S]*?)<\/PRE>/i.exec(html);
  return { title: squeeze(title?.[1] ?? "").replace(/^\[[^\]]+\]\s*/, ""), day: date === null ? null : pipermailDay(date[1] ?? ""), body: pre === null ? "" : unescaped(pre[1] ?? "").replace(/<[^>]+>/g, "") };
}

const POSITION_TITLE = /\b(post-?docs?|post-?doctoral|ph\.?d\.?s?|doctoral|faculty|professor|lecturer|hiring|jobs?|positions?|openings?|vacanc\w+|recruit\w*|fellowships?|studentships?|lab manager|research (?:assistant|associate|scientist|fellow|engineer)\w*|scientist|engineer|technician|assistantship)\b/i;
const EVENT_TITLE = /(workshop|summer school|symposium|conference|course|seminar|webinar|call for (?:papers|abstracts|participation|workshop|proposals|submissions|registration)|lecture series|registration|\bCFP\b|abstract submission|challenge|early bird|meeting|contest|special (?:issue|session)|journal|save the date|masterclass|talks?\b|\bMSc\b|\bmaster\b)/i;
const HIRING_TEXT = /(we are (?:currently )?(?:looking|recruiting|hiring|seeking|inviting)|is (?:looking|recruiting|hiring|seeking)|invites? applications|positions? (?:is|are) (?:available|open)|open(?:ing)? (?:positions?|for)|apply (?:by|before|to)|send (?:a |your )?(?:cv|resume)|applications? (?:will be|are) (?:reviewed|considered|accepted)|to apply)/i;

const NO_OPENING = /(no (?:open )?(?:positions?|vacancies|openings)\b[^.]{0,40}\b(?:currently|at the moment|at this time|available|open)|not (?:currently |actively )?(?:hiring|recruiting|accepting applications|looking)|(?:positions?|vacancies|openings) (?:is|are) (?:filled|closed))/i;

export function statesAnOpening(text: string): boolean {
  return HIRING_TEXT.test(text) && !NO_OPENING.test(text);
}

export function offersPosition(title: string, body: string): boolean {
  if (EVENT_TITLE.test(title)) {
    return false;
  }
  return POSITION_TITLE.test(title) || HIRING_TEXT.test(body.slice(0, 1200));
}

const LEAD_WORDS = /\b(bcis?|bmis?|brain[\s\-–]*(?:computer|machine)[\s\-–]*interfaces?|neuro-?prosthe\w*|neural prosthe\w*|intracortical|neural interfaces?|neural decoding|brain decoding|speech decoding|ecog|electrocorticograph\w*|motor imagery|brain implants?|implants?|neurotech\w*|intracranial|paralys\w*|locked-in)\b/gi;

export function leadWords(text: string): number {
  return (text.match(LEAD_WORDS) ?? []).length;
}

const DEFENDED = /^https:\/\/urldefense\.com\/v3\/__(.+?)__;/;

export function unwrapped(link: string): string {
  const inner = DEFENDED.exec(link)?.[1];
  if (inner === undefined) {
    return link;
  }
  return /^https:\/\/\S/.test(inner) ? inner.replace(/\*/g, "%") : "";
}

export function linksOf(text: string): string[] {
  const found = unescaped(text).match(/https:\/\/[^\s"'<>)\]]+/g) ?? [];
  return [...new Set(found.map((link) => unwrapped(link.replace(/[.,;:!?]+$/, ""))))].filter((link) => link !== "");
}

function hostOf(link: string): string {
  return (/^https:\/\/([^\s/@?#:]+)/i.exec(link)?.[1] ?? "").toLowerCase();
}

export type LinkVerdict = { readonly kind: "allowed"; readonly link: string } | { readonly kind: "none" } | { readonly kind: "refused"; readonly host: string };

export function chooseLink(domains: Domains, links: readonly string[], archiveHosts: readonly string[]): LinkVerdict {
  const own = links.filter((link) => !archiveHosts.some((host) => onDomain(hostOf(link), host)));
  const allowed = own.find((link) => {
    const host = hostOf(link);
    return institutionOf(domains, host) !== null || domains.applyHosts.some((domain) => onDomain(host, domain));
  });
  if (allowed !== undefined) {
    return { kind: "allowed", link: allowed };
  }
  const first = own[0];
  return first === undefined ? { kind: "none" } : { kind: "refused", host: hostOf(first) };
}

export function plainOfPage(html: string): string {
  return plainText(html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

export function mainHtmlOf(html: string): string {
  const cleaned = html.replace(/<(script|style|noscript|nav|header|footer|aside|form|svg|iframe|button|select)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const found = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(cleaned) ?? /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(cleaned);
  return found?.[1] ?? /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(cleaned)?.[1] ?? cleaned;
}

export function pageTitle(html: string): string | null {
  const found = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const text = found === null ? "" : squeeze(found[1] ?? "");
  return text === "" ? null : text;
}
