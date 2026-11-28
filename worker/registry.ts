import { type Lab, type Registry, type RegistrySources, type RegistryState, type AwardRecord, type PaperRecord, foldPapers, labsCsv, mergeAwards, parseNihAwards, parseNsfAwards, parseEuropePmcPage, parseRegistryState } from "../src/core/registry.ts";
import { recordEvent } from "./events.ts";
import { recordEvents } from "./store.ts";
import { type ObjectStore } from "./object-store.ts";
import { type PoliteClient } from "./conduct.ts";
import { type Database } from "./database.ts";
import { DATASET_KEYS } from "./datasets.ts";

export const REGISTRY_STATE_KEY = "registry/state.json";

export interface RegistryContext {
  readonly db: Database;
  readonly store: ObjectStore;
  readonly sources: RegistrySources;
  readonly seed: readonly Lab[];
  readonly makeClient: () => PoliteClient;
}

export interface RegistryRun {
  readonly papers: number;
  readonly awards: number;
  readonly labs: number;
  readonly added: number;
  readonly failed: readonly string[];
}

function dayAfter(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
}

function usDate(day: string): string {
  const [year, month, date] = day.split("-");
  return `${month}/${date}/${year}`;
}

async function loadState(ctx: RegistryContext): Promise<RegistryState> {
  const stored = await ctx.store.get(REGISTRY_STATE_KEY);
  if (stored !== null) {
    return parseRegistryState(JSON.parse(stored));
  }
  const first = dayAfter(ctx.sources.seedThrough);
  return { labs: ctx.seed, candidates: [], papersSince: first, awardsSince: first };
}

async function readPapers(client: PoliteClient, source: RegistrySources["europePmc"], since: string, until: string): Promise<{ papers: PaperRecord[]; complete: boolean }> {
  const query = source.query.replace("{since}", since).replace("{until}", until);
  const papers: PaperRecord[] = [];
  let cursor = "*";
  for (let page = 0; page < source.maxPages; page += 1) {
    const address = `${source.url}?${new URLSearchParams({ query, format: "json", resultType: "core", pageSize: String(source.pageSize), cursorMark: cursor }).toString()}`;
    const outcome = await client.get(address);
    if (outcome.kind !== "ok") {
      return { papers, complete: false };
    }
    const parsed = parseEuropePmcPage(JSON.parse(outcome.body), cursor);
    papers.push(...parsed.papers);
    if (parsed.next === null) {
      return { papers, complete: true };
    }
    cursor = parsed.next;
  }
  return { papers, complete: false };
}

async function readNih(client: PoliteClient, source: RegistrySources["nih"], since: string, until: string): Promise<{ awards: AwardRecord[]; complete: boolean }> {
  const awards: AwardRecord[] = [];
  for (let page = 0; page < source.maxPages; page += 1) {
    const body = JSON.stringify({
      criteria: { advanced_text_search: { operator: "or", search_field: "terms", search_text: source.query }, project_start_date: { from_date: since, to_date: until } },
      include_fields: ["ProjectStartDate", "PrincipalInvestigators", "Organization"],
      offset: page * source.pageSize,
      limit: source.pageSize,
    });
    const outcome = await client.post(source.url, body);
    if (outcome.kind !== "ok") {
      return { awards, complete: false };
    }
    const parsed = parseNihAwards(JSON.parse(outcome.body));
    awards.push(...parsed.awards);
    if ((page + 1) * source.pageSize >= parsed.total) {
      return { awards, complete: true };
    }
  }
  return { awards, complete: false };
}

async function readNsf(client: PoliteClient, source: RegistrySources["nsf"], since: string, until: string): Promise<{ awards: AwardRecord[]; complete: boolean }> {
  const awards: AwardRecord[] = [];
  for (let page = 0; page < source.maxPages; page += 1) {
    const address = `${source.url}?${new URLSearchParams({ keyword: source.query, dateStart: usDate(since), dateEnd: usDate(until), printFields: "piFirstName,piLastName,awardeeName,startDate", rpp: String(source.pageSize), offset: String(page * source.pageSize + 1) }).toString()}`;
    const outcome = await client.get(address);
    if (outcome.kind !== "ok") {
      return { awards, complete: false };
    }
    const found = parseNsfAwards(JSON.parse(outcome.body));
    awards.push(...found);
    if (found.length < source.pageSize) {
      return { awards, complete: true };
    }
  }
  return { awards, complete: false };
}

export async function runRegistry(ctx: RegistryContext, now: string): Promise<RegistryRun> {
  const today = now.slice(0, 10);
  const state = await loadState(ctx);
  const client = ctx.makeClient();
  const failed: string[] = [];
  const papers = await readPapers(client, ctx.sources.europePmc, state.papersSince, today);
  const nih = await readNih(client, ctx.sources.nih, state.awardsSince, today);
  const nsf = await readNsf(client, ctx.sources.nsf, state.awardsSince, today);
  if (!papers.complete) {
    failed.push("europe-pmc");
  }
  if (!nih.complete) {
    failed.push("nih");
  }
  if (!nsf.complete) {
    failed.push("nsf");
  }
  const folded: Registry = foldPapers(state, papers.papers);
  const awards = [...nih.awards, ...nsf.awards];
  const labs = mergeAwards(folded.labs, awards);
  const next: RegistryState = {
    labs,
    candidates: folded.candidates,
    papersSince: papers.complete ? dayAfter(today) : state.papersSince,
    awardsSince: nih.complete && nsf.complete ? dayAfter(today) : state.awardsSince,
  };
  await ctx.store.put(REGISTRY_STATE_KEY, JSON.stringify(next));
  await ctx.store.put(DATASET_KEYS.labs, labsCsv(labs));
  const started = awards.flatMap((award) => (award.started === null ? [] : [{ at: now, kind: "award.started", roleId: null, detail: { person: award.person, institution: award.institution, started: award.started } }]));
  await recordEvents(ctx.db, started);
  const run = { papers: papers.papers.length, awards: awards.length, labs: labs.length, added: labs.length - state.labs.length, failed };
  await recordEvent(ctx.db, { at: now, kind: "registry.refreshed", roleId: null, detail: { ...run, failed: failed.join(",") } });
  return run;
}

export async function loadLabs(store: ObjectStore, seed: readonly Lab[]): Promise<readonly Lab[]> {
  const stored = await store.get(REGISTRY_STATE_KEY);
  return stored === null ? seed : parseRegistryState(JSON.parse(stored)).labs;
}
