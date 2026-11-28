import { NOT_STATED } from "./role.ts";

export interface Tags {
  readonly fn: string;
  readonly level: string;
  readonly modality: string;
}

interface Rule {
  readonly label: string;
  readonly pattern: RegExp;
}

const STRONG_FUNCTIONS: readonly Rule[] = [
  { label: "Clinical, regulatory & quality", pattern: /\b(clinical|regulatory|quality|compliance|pharmacovigilance|design assurance|qa|qc)\b/i },
  {
    label: "Software, data & ML",
    pattern: /\b(software|firmware|data (scientist|engineer|analyst)|machine learning|ml|ai|backend|frontend|full[- ]stack|devops|cloud|algorithm(s)?|computational|signal processing|developer|programmer|mlops|android|ios|network engineer|security engineer|it security)\b/i,
  },
  {
    label: "Hardware & engineering",
    pattern: /\b(mechanical|electrical|hardware|manufacturing|equipment|asic|rf|microfabrication|packaging|r&d|technician|test automation|physical design|process engineer|systems engineer|electronics|analog|mixed[- ]signal|ic design|ic layout|optical|optics|robotics|robot|machinist|cnc|test engineer|verification engineer|technologist|mechatronics)\b/i,
  },
  {
    label: "Research & science",
    pattern: /\b(scientist|researcher|research|postdoc(toral)?|ph\.?d|neuroscientist|biologist|principal investigator|study director|histology|veterinary)\b/i,
  },
];

const WEAK_OPERATIONS = /\b(manager|director|coordinator|recruit(er|ing)|counsel|legal|finance|accountant|accounting|sales|account|marketing|operations|facilities|administrator|assistant|people|hr|procurement|designer|communications|business|partnership(s)?|customer|territory|product|project|program|consultant|chief of staff)\b/i;

const LEVELS: readonly Rule[] = [
  { label: "Intern", pattern: /\bintern(ship)?\b/i },
  { label: "PhD", pattern: /\bph\.?d\b/i },
  { label: "Postdoc", pattern: /\bpostdoc(toral)?\b/i },
  { label: "Senior", pattern: /\b(senior|sr\.?|staff|principal(?! investigator))\b/i },
  { label: "Lead", pattern: /\b(director|head of|vice president|vp|chief|(engineering|manufacturing|operations|software|research) manager)\b/i },
];

const MODALITIES: readonly Rule[] = [
  { label: "Intracortical", pattern: /\bintracortical\b/i },
  { label: "ECoG", pattern: /\becog\b/i },
  { label: "EEG", pattern: /\beeg\b/i },
  { label: "EMG", pattern: /\bemg\b/i },
  { label: "fNIRS", pattern: /\bfnirs\b/i },
  { label: "MEG", pattern: /\bmeg\b/i },
  { label: "Ultrasound & molecular", pattern: /\bultrasound\b/i },
  { label: "Endovascular", pattern: /\bendovascular\b/i },
];

function functionOf(title: string): string {
  const matched: string[] = [];
  let remaining = title;
  for (const rule of STRONG_FUNCTIONS) {
    if (rule.pattern.test(remaining)) {
      matched.push(rule.label);
      remaining = remaining.replace(new RegExp(rule.pattern.source, "gi"), " ");
    }
  }
  if (matched.length === 1) {
    return matched[0] ?? NOT_STATED;
  }
  if (matched.length === 0 && WEAK_OPERATIONS.test(title)) {
    return "Operations & business";
  }
  return NOT_STATED;
}

function firstMatch(rules: readonly Rule[], title: string): string {
  return rules.find((rule) => rule.pattern.test(title))?.label ?? NOT_STATED;
}

function modalityOf(title: string): string {
  const matched = MODALITIES.filter((rule) => rule.pattern.test(title));
  return matched.length === 1 ? (matched[0]?.label ?? NOT_STATED) : NOT_STATED;
}

export const MODALITY_LABELS: readonly string[] = ["Intracortical", "Endovascular", "ECoG", "EEG", "Ultrasound & molecular"];

export function tagTitle(title: string): Tags {
  return { fn: functionOf(title), level: firstMatch(LEVELS, title), modality: modalityOf(title) };
}

const UNITED_STATES = "United States";
const STATE_CODES = "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" ");
const COUNTRIES: ReadonlyMap<string, string> = new Map([
  ["usa", UNITED_STATES],
  ["us", UNITED_STATES],
  ["united states", UNITED_STATES],
  ["united states of america", UNITED_STATES],
  ["uk", "United Kingdom"],
  ["united kingdom", "United Kingdom"],
  ["england", "United Kingdom"],
  ["germany", "Germany"],
  ["deutschland", "Germany"],
  ["switzerland", "Switzerland"],
  ["spain", "Spain"],
  ["netherlands", "Netherlands"],
  ["canada", "Canada"],
  ["israel", "Israel"],
  ["japan", "Japan"],
  ["china", "China"],
  ["australia", "Australia"],
  ["italy", "Italy"],
  ["finland", "Finland"],
  ["sweden", "Sweden"],
  ["denmark", "Denmark"],
  ["france", "France"],
  ["ireland", "Ireland"],
  ["austria", "Austria"],
  ["belgium", "Belgium"],
  ["singapore", "Singapore"],
]);

export function countryOf(place: string): string | null {
  const parts = place.split(",").map((part) => part.trim());
  const last = parts[parts.length - 1] ?? "";
  const named = COUNTRIES.get(last.toLowerCase());
  if (named !== undefined) {
    return named;
  }
  if (parts.length > 1 && STATE_CODES.includes(last.toUpperCase()) && last === last.toUpperCase()) {
    return UNITED_STATES;
  }
  return null;
}
