import { type Role } from "../src/core/role.ts";

type NonEmpty<T> = readonly [T, ...T[]];

const TITLE_WORDS: NonEmpty<string> = ["Senior", "Staff", "Principal", "Junior", "Lead", "Embedded", "Firmware", "Signal", "Processing", "Machine", "Learning", "Clinical", "Research", "Associate", "Manufacturing", "Quality", "Systems", "Analog", "Neural", "Decoding", "Surgical", "Regulatory", "Software", "Data", "Mechanical", "Electrical", "Test", "Process", "Product", "Operations"];
const TITLE_NOUNS: NonEmpty<string> = ["Engineer", "Scientist", "Manager", "Technician", "Specialist", "Director", "Designer", "Coordinator", "Analyst", "Researcher"];
const FUNCTIONS: NonEmpty<string> = ["Hardware & engineering", "Software, data & ML", "Research & science", "Clinical, regulatory & quality", "Operations & business"];
const MODALITIES: NonEmpty<string> = ["Intracortical", "Endovascular", "ECoG", "EEG", "Ultrasound & molecular", "Not stated"];
const LEVELS: NonEmpty<string> = ["Intern", "PhD", "Postdoc", "Senior", "Lead", "Not stated"];
const CITIES: NonEmpty<string> = ["Austin, TX", "Boston, MA", "San Diego, CA", "Houston, TX", "Barcelona", "Zürich", "Pittsburgh, PA", "Seattle, WA", "Denver, CO", "Chicago, IL"];

function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function syntheticRoles(count: number): Role[] {
  const next = generator(20261128);
  const pick = <T>(items: NonEmpty<T>): T => items[Math.floor(next() * items.length)] ?? items[0];
  return Array.from({ length: count }, (_, position) => {
    const id = `syn-${String(position + 1).padStart(5, "0")}`;
    const title = `${pick(TITLE_WORDS)} ${pick(TITLE_WORDS)} ${pick(TITLE_NOUNS)}`;
    const employer = `Employer ${Math.floor(next() * 120)} Neurotechnologies`;
    const slug = `${employer.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${id}`;
    const day = 1 + Math.floor(next() * 28);
    const listedOn = `2026-11-${String(day).padStart(2, "0")}`;
    const place = pick(CITIES);
    return {
      id,
      slug,
      title,
      employer,
      lab: next() < 0.1 ? "Neuroengineering Lab" : null,
      places: next() < 0.15 ? [place, pick(CITIES)] : [place],
      remote: next() < 0.1,
      fn: pick(FUNCTIONS),
      level: pick(LEVELS),
      pay: null,
      modality: pick(MODALITIES),
      modalityBasis: "title",
      listedOn,
      confirmedOpenAt: "2026-11-28T06:02:00Z",
      updatedAt: `${listedOn}T00:00:00Z`,
      closedOn: null,
      foundAt: "greenhouse.io",
      applyUrl: `https://example.com/jobs/${slug}`,
      description: [],
      drawn: true,
      kind: "company",
      position: null,
      deadline: null,
    };
  });
}
