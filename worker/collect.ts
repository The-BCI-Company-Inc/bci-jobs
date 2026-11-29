import { type CatalogueEntry } from "../src/core/catalogue.ts";
import { type Lab } from "../src/core/registry.ts";
import { adapterFor } from "./adapters/index.ts";
import { type PoliteClient } from "./conduct.ts";
import { DATASET_KEYS, buildDatasets } from "./datasets.ts";
import { buildDue } from "./build-gate.ts";
import { changesOf, type Database } from "./database.ts";
import { recordEvent } from "./events.ts";
import { endLabPosts } from "./lab-door.ts";
import { runLabPages } from "./labpages.ts";
import { runSearch } from "./search.ts";
import { endLeadRoles, runLeads } from "./leads.ts";
import { type ObjectStore } from "./object-store.ts";
import { readOrganisation, type SourceReport } from "./read-source.ts";
import { publishSnapshot, type PublishResult } from "./snapshot.ts";
import { POSITION_RULES_TEXT } from "../src/core/academic.ts";
import { TAG_RULES_TEXT } from "../src/core/tags.ts";
import { sha256Hex } from "./shadow.ts";
import { forgetMarkersWhenRulesChange, isDue, readSources } from "./sources.ts";
import { recordEvents } from "./store.ts";

export const LOCK_NAME = "collector-lock";
export const LOCK_STALE_MILLISECONDS = 14 * 60 * 1000;
export const MAX_DETAILS_PER_RUN = 120;

export interface CollectContext {
  readonly db: Database;
  readonly store: ObjectStore;
  readonly catalogue: readonly CatalogueEntry[];
  readonly makeClient: () => PoliteClient;
  readonly requestBuild: ((now: string, key: string) => Promise<void>) | null;
  readonly confirmLive: ((now: string) => Promise<unknown>) | null;
  readonly labs: (() => Promise<readonly Lab[]>) | null;
  readonly leads?: boolean;
  readonly searchKey?: string | null;
}

export interface CollectionRun {
  readonly at: string;
  readonly skipped: boolean;
  readonly reports: readonly SourceReport[];
  readonly published: PublishResult | null;
}

async function acquire(db: Database, now: string): Promise<boolean> {
  const stale = new Date(Date.parse(now) - LOCK_STALE_MILLISECONDS).toISOString();
  const result = await db
    .prepare("UPDATE pointer SET snapshot_key = 'running', moved_at = ? WHERE name = ? AND (snapshot_key IS NULL OR moved_at < ?)")
    .bind(now, LOCK_NAME, stale)
    .run();
  return changesOf(result) === 1;
}

async function release(db: Database): Promise<void> {
  await db.prepare("UPDATE pointer SET snapshot_key = NULL WHERE name = ?").bind(LOCK_NAME).run();
}

function hostOf(organisation: CatalogueEntry): string {
  const adapter = adapterFor(organisation.vendor);
  return adapter === undefined ? organisation.vendor : new URL(adapter.listUrl(organisation.token)).host;
}

function byHost(organisations: readonly CatalogueEntry[]): CatalogueEntry[][] {
  const groups = new Map<string, CatalogueEntry[]>();
  for (const organisation of organisations) {
    groups.set(hostOf(organisation), [...(groups.get(hostOf(organisation)) ?? []), organisation]);
  }
  return [...groups.values()];
}

export async function collect(ctx: CollectContext, now: string): Promise<CollectionRun> {
  if (!(await acquire(ctx.db, now))) {
    await recordEvent(ctx.db, { at: now, kind: "collector.skipped", roleId: null, detail: { reason: "another run holds the lock" } });
    return { at: now, skipped: true, reports: [], published: null };
  }
  try {
    await forgetMarkersWhenRulesChange(ctx.db, (await sha256Hex(`${TAG_RULES_TEXT}\n${POSITION_RULES_TEXT}`)).slice(0, 16));
    const sources = await readSources(ctx.db);
    const due = ctx.catalogue.filter((organisation) => isDue(sources.get(organisation.id), now, organisation.cadence));
    await recordEvent(ctx.db, { at: now, kind: "collector.tick", roleId: null, detail: { sources: due.length } });
    const client = ctx.makeClient();
    const budget = { remaining: MAX_DETAILS_PER_RUN };
    const labs = ctx.labs === null ? [] : await ctx.labs();
    const groups = await Promise.all(
      byHost(due).map(async (group) => {
        const reports: SourceReport[] = [];
        for (const organisation of group) {
          reports.push(await readOrganisation({ db: ctx.db, client, now, budget, labs }, organisation, sources.get(organisation.id)));
        }
        return reports;
      }),
    );
    const reports = groups.flat();
    if (ctx.leads === true) {
      await runLeads({ db: ctx.db, client, labs, now });
      await runLabPages({ db: ctx.db, client, labs, now });
      await runSearch({ db: ctx.db, client, labs, now, apiKey: ctx.searchKey ?? null });
    }
    await recordEvents(
      ctx.db,
      client.events.map((entry) => ({ at: now, kind: entry.kind, roleId: null, detail: { host: entry.host, status: entry.status } })),
    );
    await endLabPosts(ctx.db, now);
    await endLeadRoles(ctx.db, now);
    const published = await publishSnapshot(ctx.db, ctx.store, ctx.catalogue, now);
    if (published.published || (await ctx.store.get(DATASET_KEYS.roles)) === null) {
      await buildDatasets(ctx.db, ctx.store, ctx.catalogue, now);
    }
    if (ctx.requestBuild !== null) {
      const decision = await buildDue(ctx.db, now);
      if (decision.due) {
        await ctx.requestBuild(now, decision.key);
      }
    }
    if (ctx.confirmLive !== null) {
      await ctx.confirmLive(now);
    }
    await recordEvent(ctx.db, {
      at: now,
      kind: "collector.finished",
      roleId: null,
      detail: { read: reports.length, failed: reports.filter((report) => report.result === "failed" || report.result === "unreadable").length, published: published.published },
    });
    return { at: now, skipped: false, reports, published };
  } finally {
    await release(ctx.db);
  }
}
