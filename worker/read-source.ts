import { type CatalogueEntry } from "../src/core/catalogue.ts";
import { type Lab } from "../src/core/registry.ts";
import { DoorError } from "../src/core/door.ts";
import { adapterFor } from "./adapters/index.ts";
import { type Posting } from "./adapters/types.ts";
import { type PoliteClient } from "./conduct.ts";
import { type Database } from "./database.ts";
import { roleId } from "./door.ts";
import { type NewEvent } from "./events.ts";
import { planSource, type StoredRole } from "./lifecycle.ts";
import { type SourceState, writeSource } from "./sources.ts";
import { applyPlan, readOrganisationRoles, readTakenSlugs } from "./store.ts";

export interface DetailBudget {
  remaining: number;
}

export type SourceResult = "applied" | "held" | "refused" | "not-modified" | "failed" | "unreadable";

export interface SourceReport {
  readonly organisationId: string;
  readonly result: SourceResult;
  readonly postings: number;
}

export interface ReadContext {
  readonly db: Database;
  readonly client: PoliteClient;
  readonly now: string;
  readonly budget: DetailBudget;
  readonly labs: readonly Lab[];
}

function event(ctx: ReadContext, kind: string, organisation: CatalogueEntry, detail: Record<string, string | number | null>): NewEvent {
  return { at: ctx.now, kind, roleId: null, detail: { organisation: organisation.id, ...detail } };
}

async function finish(ctx: ReadContext, organisation: CatalogueEntry, before: SourceState | undefined, result: SourceResult, change: { etag?: string | null; ok: boolean; openCount?: number }, events: readonly NewEvent[], postings: number): Promise<SourceReport> {
  await writeSource(ctx.db, {
    organisationId: organisation.id,
    etag: change.etag === undefined ? (before?.etag ?? null) : change.etag,
    checkedAt: ctx.now,
    lastOkAt: change.ok ? ctx.now : (before?.lastOkAt ?? null),
    status: result,
    openCount: change.openCount ?? before?.openCount ?? 0,
  });
  await applyPlan(ctx.db, organisation.id, { outcome: "applied", writes: [], events });
  return { organisationId: organisation.id, result, postings };
}

function needsDetail(posting: Posting, previous: StoredRole | undefined): boolean {
  return previous === undefined || previous.changeStamp === null || previous.changeStamp !== posting.changeStamp;
}

async function withDetail(ctx: ReadContext, organisation: CatalogueEntry, postings: readonly Posting[], stored: readonly StoredRole[]): Promise<Posting[]> {
  const adapter = adapterFor(organisation.vendor);
  const byId = new Map(stored.map((entry) => [entry.role.id, entry]));
  const completed: Posting[] = [];
  for (const posting of postings) {
    const url = adapter?.detailUrl(organisation.token, posting) ?? null;
    if (adapter === undefined || url === null || !needsDetail(posting, byId.get(roleId(organisation, posting.sourceId)))) {
      completed.push(posting);
      continue;
    }
    if (ctx.budget.remaining <= 0) {
      completed.push({ ...posting, changeStamp: null });
      continue;
    }
    ctx.budget.remaining -= 1;
    const answer = await ctx.client.get(url, {});
    if (answer.kind === "ok") {
      try {
        const detail = adapter.parseDetail(answer.body);
        completed.push(detail === null ? posting : { ...posting, descriptionHtml: detail.descriptionHtml, postedOn: detail.postedOn ?? posting.postedOn, pay: detail.pay ?? posting.pay });
        continue;
      } catch (error) {
        if (!(error instanceof DoorError)) {
          throw error;
        }
      }
    }
    completed.push({ ...posting, changeStamp: null });
  }
  return completed;
}

export async function readOrganisation(ctx: ReadContext, organisation: CatalogueEntry, before: SourceState | undefined): Promise<SourceReport> {
  const adapter = adapterFor(organisation.vendor);
  if (adapter === undefined) {
    return finish(ctx, organisation, before, "failed", { ok: false }, [event(ctx, "source.failed", organisation, { reason: "no adapter for this vendor" })], 0);
  }
  const waiting = (await readOrganisationRoles(ctx.db, organisation.id)).some((entry) => entry.changeStamp === null && entry.role.closedOn === null);
  const answer = await ctx.client.get(adapter.listUrl(organisation.token), before?.etag === null || before === undefined || waiting ? {} : { "If-None-Match": before.etag });
  if (answer.kind === "not-modified") {
    return finish(ctx, organisation, before, "not-modified", { ok: true }, [], 0);
  }
  if (answer.kind !== "ok") {
    const reason = answer.kind === "error" ? answer.message.slice(0, 200) : answer.kind === "missing" || answer.kind === "stopped" ? `${answer.kind} ${answer.status}` : answer.kind;
    return finish(ctx, organisation, before, "failed", { ok: false }, [event(ctx, "source.failed", organisation, { reason })], 0);
  }
  let postings: readonly Posting[];
  try {
    postings = adapter.parseList(answer.body, organisation.token);
  } catch (error) {
    if (!(error instanceof DoorError)) {
      throw error;
    }
    return finish(ctx, organisation, before, "unreadable", { ok: false }, [event(ctx, "source.unreadable", organisation, { reason: error.message.slice(0, 200) })], 0);
  }
  const stored = await readOrganisationRoles(ctx.db, organisation.id);
  const detailed = await withDetail(ctx, organisation, postings, stored);
  const plan = planSource({ organisation, now: ctx.now, stored, takenSlugs: await readTakenSlugs(ctx.db), postings: detailed, labs: ctx.labs });
  await applyPlan(ctx.db, organisation.id, plan);
  const openCount = (await readOrganisationRoles(ctx.db, organisation.id)).filter((entry) => entry.role.closedOn === null).length;
  await writeSource(ctx.db, {
    organisationId: organisation.id,
    etag: answer.etag,
    checkedAt: ctx.now,
    lastOkAt: plan.outcome === "refused" ? (before?.lastOkAt ?? null) : ctx.now,
    status: plan.outcome,
    openCount,
  });
  return { organisationId: organisation.id, result: plan.outcome, postings: postings.length };
}
