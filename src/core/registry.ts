import { DoorError, asFields, asList, dateOrNullField, textField } from "./door.ts";

export type LabRule = "A" | "B" | "A+B";

export interface Lab {
  readonly person: string;
  readonly institution: string;
  readonly country: string;
  readonly rule: LabRule;
  readonly papers: number;
  readonly awards: number;
  readonly latest: string | null;
}

function countField(fields: Readonly<Record<string, unknown>>, key: string, where: string): number {
  const value = fields[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new DoorError(`${where}.${key}`, "expected a whole number");
  }
  return value;
}

export function parseLabs(raw: unknown): readonly Lab[] {
  return asList(raw, "labs").map((entry, index) => {
    const where = `labs[${index}]`;
    const fields = asFields(entry, where);
    const rule = textField(fields, "rule", where);
    if (rule !== "A" && rule !== "B" && rule !== "A+B") {
      throw new DoorError(`${where}.rule`, 'expected "A", "B" or "A+B"');
    }
    return {
      person: textField(fields, "person", where),
      institution: textField(fields, "institution", where),
      country: typeof fields["country"] === "string" ? fields["country"] : "",
      rule,
      papers: countField(fields, "papers", where),
      awards: countField(fields, "awards", where),
      latest: dateOrNullField(fields, "latest", where),
    } satisfies Lab;
  });
}

export function labsCsv(labs: readonly Lab[]): string {
  const quote = (value: string): string => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const header = "person,institution,country,rule,papers,awards,latest";
  return `${[header, ...labs.map((lab) => [lab.person, lab.institution, lab.country, lab.rule, String(lab.papers), String(lab.awards), lab.latest ?? ""].map(quote).join(","))].join("\n")}\n`;
}

function plainLetters(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "");
}

const GENERIC_WORDS = new Set(
  "university universite universidad universita universitat institute institut technology technical medical medicine engineering studies california college school hospital national health sciences science research center centre state department faculty laboratory academy affiliated clinic clinical foundation".split(" "),
);

const ALIASES: readonly (readonly [string, string])[] = [
  ["california institute of technology", "caltech"],
  ["uc san francisco", "california san francisco"],
  ["ucsf", "california san francisco"],
  ["uc davis", "california davis"],
  ["ucla", "california los angeles"],
  ["ucsd", "california san diego"],
  ["uc berkeley", "california berkeley"],
  ["uc irvine", "california irvine"],
  ["uc santa barbara", "california santa barbara"],
  ["uc riverside", "california riverside"],
  ["uc merced", "california merced"],
  ["uc santa cruz", "california santa cruz"],
  ["usc", "southern california"],
  ["mit", "massachusetts institute technology"],
  ["cmu", "carnegie mellon"],
  ["eth zurich", "swiss federal institute technology zurich"],
  ["epfl", "federal polytechnic lausanne"],
  ["tum", "technical university munich"],
];

const TOKEN_CACHE = new Map<string, ReadonlySet<string>>();

export function institutionTokens(name: string): ReadonlySet<string> {
  const cached = TOKEN_CACHE.get(name);
  if (cached !== undefined) {
    return cached;
  }
  let text = name.toLowerCase();
  for (const [alias, full] of ALIASES) {
    text = text.replace(new RegExp(`\\b${alias}\\b`, "g"), full);
  }
  const tokens = new Set((plainLetters(text).toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((token) => !GENERIC_WORDS.has(token)));
  TOKEN_CACHE.set(name, tokens);
  return tokens;
}

export function sameInstitution(left: string, right: string): boolean {
  const wanted = institutionTokens(right);
  return [...institutionTokens(left)].some((token) => wanted.has(token));
}

export function admittedInstitution(labs: readonly Lab[], institution: string): boolean {
  const wanted = institutionTokens(institution);
  return wanted.size > 0 && labs.some((lab) => [...institutionTokens(lab.institution)].some((token) => wanted.has(token)));
}

export function labsAt(labs: readonly Lab[], institution: string): readonly Lab[] {
  return labs.filter((lab) => sameInstitution(lab.institution, institution));
}

const PHRASE = /(brain[\s\-–]*(computer|machine)[\s\-–]*interface|neuroprosthe\w*|intracortical|brain[\s\-–]*spine interface|neural interface)/i;
const ABBREVIATION = /\b(BCIs?|BMIs?)\b/;
const CONTEXT = /(brain|EEG|neural|cortex|cortical|motor imagery|neuro|ECoG|electrocortico|decod)/i;

export function isBciPaper(title: string, abstract: string): boolean {
  const text = `${title} ${abstract}`;
  return PHRASE.test(text) || (ABBREVIATION.test(text) && CONTEXT.test(text));
}

const INSTITUTION_PART = /(universit|universid|université|università|universität|college|polytechni|\beth\b|epfl|cnrs|inserm|inria|max planck|fraunhofer|karolinska|riken|national institutes|veterans|mayo clinic|cleveland clinic|janelia|\bcsic\b|\bkaist\b|\bunist\b|\bnus\b|\bntu\b)/i;
const WEAK_INSTITUTION_PART = /(institut|hospital|clinic|klinik|academy|akademie|medical cent|health sci|research cent|brain institute)/i;
const GENERIC_FIRST = /^(department|dept|division|school|faculty|laboratory|lab|centre|center|section|unit|program|programme|key lab|state key|college of)\b/i;

const COUNTRY_NAMES: ReadonlyMap<string, string> = new Map([
  ["usa", "US"], ["united states", "US"], ["united states of america", "US"], ["china", "CN"], ["p.r. china", "CN"], ["pr china", "CN"], ["hong kong", "HK"], ["taiwan", "TW"],
  ["japan", "JP"], ["korea", "KR"], ["south korea", "KR"], ["republic of korea", "KR"], ["india", "IN"], ["germany", "DE"], ["france", "FR"], ["united kingdom", "GB"], ["uk", "GB"],
  ["england", "GB"], ["scotland", "GB"], ["italy", "IT"], ["spain", "ES"], ["netherlands", "NL"], ["the netherlands", "NL"], ["switzerland", "CH"], ["austria", "AT"], ["canada", "CA"],
  ["australia", "AU"], ["brazil", "BR"], ["iran", "IR"], ["turkey", "TR"], ["israel", "IL"], ["sweden", "SE"], ["denmark", "DK"], ["norway", "NO"], ["finland", "FI"], ["belgium", "BE"],
  ["portugal", "PT"], ["poland", "PL"], ["singapore", "SG"], ["russia", "RU"], ["ireland", "IE"],
]);

export interface ParsedInstitution {
  readonly name: string;
  readonly country: string;
}

export function institutionOf(affiliation: string): ParsedInstitution | null {
  const parts = plainLetters(affiliation).split(/[;,]/).map((part) => part.trim()).filter((part) => part !== "");
  const last = (parts.at(-1) ?? "").toLowerCase().replace(/[\s.]+$/, "").replace(/\s*\d+\s*/g, " ").trim();
  const country = COUNTRY_NAMES.get(last) ?? "";
  const strong = parts.find((part) => INSTITUTION_PART.test(part) && !GENERIC_FIRST.test(part));
  const name = strong ?? parts.find((part) => WEAK_INSTITUTION_PART.test(part) && !GENERIC_FIRST.test(part));
  return name === undefined ? null : { name, country };
}

const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "phd", "md"]);

export function personKey(fullName: string): string {
  const parts = plainLetters(fullName).replace(/[.,]/g, " ").split(/\s+/).filter((part) => part !== "" && !SUFFIXES.has(part.toLowerCase()));
  const first = parts[0];
  const last = parts.at(-1);
  if (parts.length < 2 || first === undefined || last === undefined) {
    return "";
  }
  const surnameFirst = /^[A-Z]{1,3}$/.test(last) && !/^[A-Z]{1,3}$/.test(first);
  const surname = surnameFirst ? (parts.at(-2) ?? first) : last;
  return `${surname.toLowerCase()}|${(surnameFirst ? last : first).charAt(0).toLowerCase()}`;
}

export function titleCase(name: string): string {
  return name.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (_, edge: string, letter: string) => `${edge}${letter.toUpperCase()}`).replace(/\s+/g, " ").trim();
}

export interface PaperRecord {
  readonly title: string;
  readonly abstract: string;
  readonly lastAuthor: string;
  readonly authorCount: number;
  readonly affiliation: string;
  readonly published: string;
}

export const MIN_PAPERS_FOR_A_LAB = 2;

export interface Candidate {
  readonly person: string;
  readonly institution: string;
  readonly country: string;
  readonly papers: number;
  readonly latest: string;
}

export interface Registry {
  readonly labs: readonly Lab[];
  readonly candidates: readonly Candidate[];
}

const EMPTY_REGISTRY: Registry = { labs: [], candidates: [] };

function laterOf(left: string, right: string): string {
  return left > right ? left : right;
}

export function foldPapers(registry: Registry, papers: readonly PaperRecord[]): Registry {
  const labs: Lab[] = registry.labs.map((lab) => ({ ...lab }));
  const candidates = new Map<string, Candidate>(registry.candidates.map((candidate) => [`${personKey(candidate.person)}@${[...institutionTokens(candidate.institution)].sort().join(" ")}`, candidate]));
  for (const paper of papers) {
    if (!isBciPaper(paper.title, paper.abstract) || paper.authorCount < 2) {
      continue;
    }
    const institution = institutionOf(paper.affiliation);
    const person = personKey(paper.lastAuthor);
    if (institution === null || person === "") {
      continue;
    }
    const day = paper.published.slice(0, 10);
    const index = labs.findIndex((lab) => personKey(lab.person) === person && sameInstitution(lab.institution, institution.name));
    const lab = labs[index];
    if (lab !== undefined) {
      labs[index] = { ...lab, rule: lab.rule === "B" ? "A+B" : lab.rule, papers: lab.papers + 1, latest: latestOf(lab.latest, day) };
      continue;
    }
    const key = `${person}@${[...institutionTokens(institution.name)].sort().join(" ")}`;
    const known = candidates.get(key);
    const next: Candidate = {
      person: paper.lastAuthor,
      institution: institution.name,
      country: institution.country === "" ? (known?.country ?? "") : institution.country,
      papers: (known?.papers ?? 0) + 1,
      latest: laterOf(known?.latest ?? "", day),
    };
    if (next.papers >= MIN_PAPERS_FOR_A_LAB) {
      candidates.delete(key);
      labs.push({ person: next.person, institution: next.institution, country: next.country, rule: "A", papers: next.papers, awards: 0, latest: next.latest === "" ? null : next.latest });
    } else {
      candidates.set(key, next);
    }
  }
  return { labs: labs.sort((a, b) => b.papers + b.awards - (a.papers + a.awards) || a.person.localeCompare(b.person)), candidates: [...candidates.values()] };
}

export function labsFromPapers(papers: readonly PaperRecord[]): Lab[] {
  return [...foldPapers(EMPTY_REGISTRY, papers).labs];
}

export interface AwardRecord {
  readonly person: string;
  readonly institution: string;
  readonly country: string;
  readonly started: string | null;
}

function latestOf(left: string | null, right: string | null): string | null {
  return [left, right].flatMap((date) => (date === null || date === "" ? [] : [date])).sort().at(-1) ?? null;
}

export function mergeAwards(labs: readonly Lab[], awards: readonly AwardRecord[]): Lab[] {
  const merged: Lab[] = labs.map((lab) => ({ ...lab }));
  const keyOf = (name: string): string => personKey(name);
  const added = new Map<string, Lab>();
  for (const award of awards) {
    const person = keyOf(award.person);
    if (person === "") {
      continue;
    }
    const index = merged.findIndex((lab) => keyOf(lab.person) === person && sameInstitution(lab.institution, award.institution));
    const existing = merged[index];
    if (existing !== undefined) {
      merged[index] = { ...existing, rule: "A+B", awards: existing.awards + 1, latest: latestOf(existing.latest, award.started) };
      continue;
    }
    const key = `${person}@${[...institutionTokens(award.institution)].sort().join(" ")}`;
    const before = added.get(key);
    added.set(key, { person: award.person, institution: award.institution, country: award.country, rule: "B", papers: 0, awards: (before?.awards ?? 0) + 1, latest: latestOf(before?.latest ?? null, award.started) });
  }
  return [...merged, ...added.values()];
}

function listIn(fields: Readonly<Record<string, unknown>>, key: string, where: string): readonly unknown[] {
  const value = fields[key];
  return value === undefined || value === null ? [] : asList(value, `${where}.${key}`);
}

function textIn(fields: Readonly<Record<string, unknown>>, key: string): string {
  const value = fields[key];
  return typeof value === "string" ? value : "";
}

export interface EuropePmcPage {
  readonly papers: readonly PaperRecord[];
  readonly next: string | null;
}

function nameOf(author: Readonly<Record<string, unknown>>): string {
  const given = textIn(author, "firstName");
  const family = textIn(author, "lastName");
  return given !== "" && family !== "" ? `${given} ${family}` : textIn(author, "fullName");
}

export function parseEuropePmcPage(raw: unknown, cursor: string): EuropePmcPage {
  const page = asFields(raw, "Europe PMC page");
  const results = listIn(asFields(page["resultList"], "Europe PMC page.resultList"), "result", "resultList");
  const papers = results.flatMap((entry, index) => {
    const where = `result[${index}]`;
    const record = asFields(entry, where);
    const authors = listIn(asFields(record["authorList"] ?? {}, `${where}.authorList`), "author", `${where}.authorList`);
    const last = authors.at(-1);
    if (last === undefined) {
      return [];
    }
    const author = asFields(last, `${where}.author`);
    const detailed = listIn(asFields(author["authorAffiliationDetailsList"] ?? {}, `${where}.authorAffiliationDetailsList`), "authorAffiliation", where).map((item) => textIn(asFields(item, where), "affiliation"));
    const affiliation = detailed.find((text) => text !== "") ?? textIn(record, "affiliation");
    return [{ title: textIn(record, "title"), abstract: textIn(record, "abstractText"), lastAuthor: nameOf(author), authorCount: authors.length, affiliation, published: textIn(record, "firstPublicationDate") }];
  });
  const next = page["nextCursorMark"];
  return { papers, next: typeof next === "string" && next !== cursor && results.length > 0 ? next : null };
}

export function parseNihAwards(raw: unknown): { readonly awards: readonly AwardRecord[]; readonly total: number } {
  const page = asFields(raw, "NIH page");
  const awards = listIn(page, "results", "NIH page").flatMap((entry, index) => {
    const project = asFields(entry, `results[${index}]`);
    const organization = asFields(project["organization"] ?? {}, `results[${index}].organization`);
    const started = textIn(project, "project_start_date").slice(0, 10);
    return listIn(project, "principal_investigators", `results[${index}]`).flatMap((person) => {
      const fields = asFields(person, "principal investigator");
      const name = titleCase(`${textIn(fields, "first_name")} ${textIn(fields, "last_name")}`);
      return name === "" ? [] : [{ person: name, institution: titleCase(textIn(organization, "org_name")), country: "US", started: started === "" ? null : started }];
    });
  });
  const meta = asFields(page["meta"] ?? {}, "NIH page.meta");
  return { awards, total: typeof meta["total"] === "number" ? meta["total"] : 0 };
}

export function parseNsfAwards(raw: unknown): readonly AwardRecord[] {
  const response = asFields(asFields(raw, "NSF page")["response"] ?? {}, "NSF page.response");
  return listIn(response, "award", "NSF response").flatMap((entry, index) => {
    const award = asFields(entry, `award[${index}]`);
    const name = `${textIn(award, "piFirstName")} ${textIn(award, "piLastName")}`.trim();
    const started = textIn(award, "startDate");
    const parts = started.split("/");
    return name === "" ? [] : [{ person: name, institution: textIn(award, "awardeeName"), country: "US", started: parts.length === 3 ? `${parts[2]}-${parts[0]}-${parts[1]}` : null }];
  });
}

export interface SourceRule {
  readonly url: string;
  readonly query: string;
  readonly pageSize: number;
  readonly maxPages: number;
}

export interface RegistrySources {
  readonly seedThrough: string;
  readonly europePmc: SourceRule;
  readonly nih: SourceRule;
  readonly nsf: SourceRule;
}

function parseSourceRule(raw: unknown, where: string): SourceRule {
  const fields = asFields(raw, where);
  const url = textField(fields, "url", where);
  if (!/^https:\/\/[^\s/]+\//.test(url)) {
    throw new DoorError(`${where}.url`, "expected an https address");
  }
  return { url, query: textField(fields, "query", where), pageSize: countField(fields, "pageSize", where), maxPages: countField(fields, "maxPages", where) };
}

export function parseRegistrySources(raw: unknown): RegistrySources {
  const fields = asFields(raw, "registry sources");
  const seedThrough = textField(fields, "seedThrough", "registry sources");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(seedThrough)) {
    throw new DoorError("registry sources.seedThrough", "expected a day as year-month-day");
  }
  return { seedThrough, europePmc: parseSourceRule(fields["europePmc"], "europePmc"), nih: parseSourceRule(fields["nih"], "nih"), nsf: parseSourceRule(fields["nsf"], "nsf") };
}

export interface RegistryState extends Registry {
  readonly papersSince: string;
  readonly awardsSince: string;
}

export function parseRegistryState(raw: unknown): RegistryState {
  const fields = asFields(raw, "registry state");
  const candidates = asList(fields["candidates"], "registry state.candidates").map((entry, index) => {
    const where = `candidates[${index}]`;
    const candidate = asFields(entry, where);
    return { person: textField(candidate, "person", where), institution: textField(candidate, "institution", where), country: typeof candidate["country"] === "string" ? candidate["country"] : "", papers: countField(candidate, "papers", where), latest: typeof candidate["latest"] === "string" ? candidate["latest"] : "" } satisfies Candidate;
  });
  return { labs: parseLabs(fields["labs"]), candidates, papersSince: textField(fields, "papersSince", "registry state"), awardsSince: textField(fields, "awardsSince", "registry state") };
}
