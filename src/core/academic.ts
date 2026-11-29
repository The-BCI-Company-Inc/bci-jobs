import { institutionTokens, labsAt, personKey, type Lab } from "./registry.ts";
import { type Position } from "./role.ts";

const POSITION_RULES: readonly (readonly [Position, RegExp])[] = [
  ["Postdoc", /\b(post[\s-]?doc\w*|post[\s-]?doctoral|research(?:er)? fellow|postdoc)\b/i],
  ["PhD place", /\b(ph\.?d\.?|doctoral|doctorate|doktorand\w*|graduate (?:student|research assistant)|promovend\w*|doctoral candidate|m\.?sc\.? (?:student|thesis))\b/i],
  ["Faculty", /\b((?:assistant|associate|full|tenure[\s-]track|tenured)\s+professor|professor|lecturer|reader|faculty|chair|principal investigator|group leader|tenure[\s-]track)\b/i],
  ["Research engineer", /\b(research (?:software )?engineer|research software|software engineer|data scientist|scientific programmer|research programmer|electronics engineer|hardware engineer|signal processing engineer)\b/i],
  ["Facility", /\b(core facility|facility manager|facility director|imaging facility|neurosurgery core|operating room|surgical core|vivarium|animal facility)\b/i],
  ["Staff", /\b(specialist|professional researcher|project scientist|research scientist|research (?:assistant|associate|coordinator|technician)|lab(?:oratory)? (?:manager|technician|coordinator)|technician|coordinator|research specialist|clinical research|project manager|administrator)\b/i],
];

export const POSITION_RULES_TEXT: string = POSITION_RULES.map(([position, pattern]) => `${position}${pattern.source}`).join("\n");

export function positionOf(title: string): Position | null {
  for (const [position, pattern] of POSITION_RULES) {
    if (pattern.test(title)) {
      return position;
    }
  }
  return null;
}

const STRICT_WORDS = /\b(bcis?|bmis?|brain[\s\-–]*(?:computer|machine)[\s\-–]*interfaces?|neuroprosthe\w*|intracortical|neural interfaces?|neural decoding|brain decoding|speech decoding|ecog|electrocorticograph\w*|motor imagery|neural prosthe\w*)\b/gi;

export const STRICT_WORDS_IN_TEXT = 3;

export function strictWordCount(text: string): number {
  return (text.match(STRICT_WORDS) ?? []).length;
}

export type Admission = "lab" | "title" | "text" | "none";

export interface AcademicOpening {
  readonly institution: string;
  readonly title: string;
  readonly lab: string | null;
  readonly text: string;
}

function surnameOf(person: string): string {
  const key = personKey(person);
  return key === "" ? "" : (key.split("|")[0] ?? "");
}

function namesAPrincipalInvestigator(labs: readonly Lab[], opening: AcademicOpening): boolean {
  const haystack = ` ${[opening.title, opening.lab ?? "", opening.text].join(" ").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, " ")} `;
  return labs.some((lab) => {
    const surname = surnameOf(lab.person);
    return surname.length >= 3 && haystack.includes(` ${surname} `);
  });
}

export function admission(labs: readonly Lab[], opening: AcademicOpening): Admission {
  if (institutionTokens(opening.institution).size > 0 && namesAPrincipalInvestigator(labsAt(labs, opening.institution), opening)) {
    return "lab";
  }
  if (strictWordCount(opening.title) > 0) {
    return "title";
  }
  if (strictWordCount(opening.text) >= STRICT_WORDS_IN_TEXT) {
    return "text";
  }
  return "none";
}
