import { type CatalogueEntry } from "../src/core/catalogue.ts";
import { type Lab } from "../src/core/registry.ts";
import { DoorError } from "../src/core/door.ts";
import { adapterFor } from "./adapters/index.ts";
import { type Posting } from "./adapters/types.ts";
import { type Outcome, type PoliteClient } from "./conduct.ts";
import { type Database } from "./database.ts";
import { roleId } from "./door.ts";
import { type NewEvent } from "./events.ts";
import { admitted, planSource, type StoredRole } from "./lifecycle.ts";
import { type SourceState, writeSource } from "./sources.ts";
import { applyPlan, readOrganisationRoles, readSeenPostings, readTakenSlugs, recordSeenPostings, seenKey } from "./store.ts";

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

function fromStored(posting: Posting, previous: StoredRole): Posting {
  const role = previous.role;
  return { ...posting, title: role.title, employer: role.employer, place: role.places.join(", "), deadline: role.deadline, postedOn: role.listedOn, descriptionHtml: null };
}

interface Detailed {
  readonly postings: readonly Posting[];
  readonly examined: readonly Posting[];
}

async function withDetail(ctx: ReadContext, organisation: CatalogueEntry, postings: readonly Posting[], stored: readonly StoredRole[], seen: ReadonlySet<string>): Promise<Detailed> {
  const adapter = adapterFor(organisation.vendor);
  const byId = new Map(stored.map((entry) => [entry.role.id, entry]));
  const completed: Posting[] = [];
  const examined: Posting[] = [];
  let used = 0;
  for (const posting of postings) {
    const url = adapter?.detailUrl(organisation.token, posting) ?? null;
    const previous = byId.get(roleId(organisation, posting.sourceId));
    if (adapter === undefined || url === null) {
      completed.push(posting);
      continue;
    }
    if (!needsDetail(posting, previous)) {
      completed.push(adapter.detailRequired === true && previous !== undefined ? fromStored(posting, previous) : posting);
      continue;
    }
    if (adapter.detailRequired === true && previous === undefined && seen.has(seenKey(posting.sourceId, posting.changeStamp ?? ""))) {
      continue;
    }
    if (ctx.budget.remaining <= 0 || used >= (adapter.maxDetails ?? Number.MAX_SAFE_INTEGER)) {
      if (adapter.detailRequired !== true) {
        completed.push({ ...posting, changeStamp: null });
      } else if (previous !== undefined) {
        completed.push(fromStored(posting, previous));
      }
      continue;
    }
    ctx.budget.remaining -= 1;
    used += 1;
    const answer = await ctx.client.get(url, {});
    if (answer.kind === "ok") {
      try {
        const detail = adapter.parseDetail(answer.body);
        if (detail !== null) {
          const merged: Posting = {
            ...posting,
            title: detail.title ?? posting.title,
            employer: detail.employer ?? posting.employer,
            place: detail.place ?? posting.place,
            deadline: detail.deadline ?? posting.deadline,
            descriptionHtml: detail.descriptionHtml,
            postedOn: detail.postedOn ?? posting.postedOn,
            pay: detail.pay ?? posting.pay,
          };
          completed.push(merged);
          examined.push(merged);
          continue;
        }
      } catch (error) {
        if (!(error instanceof DoorError)) {
          throw error;
        }
      }
    }
    if (adapter.detailRequired !== true) {
      completed.push({ ...posting, changeStamp: null });
    } else if (previous !== undefined) {
      completed.push(fromStored(posting, previous));
    }
  }
  return { postings: completed, examined };
}

async function postEach(client: PoliteClient, url: string, bodies: readonly string[]): Promise<Outcome[]> {
  const answers: Outcome[] = [];
  for (const body of bodies) {
    const answer = await client.post(url, body);
    answers.push(answer);
    if (answer.kind !== "ok") {
      break;
    }
  }
  return answers;
}

function distinctPostings(postings: readonly Posting[]): Posting[] {
  const seen = new Set<string>();
  return postings.filter((posting) => (seen.has(posting.sourceId) ? false : (seen.add(posting.sourceId), true)));
}

export async function readOrganisation(ctx: ReadContext, organisation: CatalogueEntry, before: SourceState | undefined): Promise<SourceReport> {
  const adapter = adapterFor(organisation.vendor);
  if (adapter === undefined) {
    return finish(ctx, organisation, before, "failed", { ok: false }, [event(ctx, "source.failed", organisation, { reason: "no adapter for this vendor" })], 0);
  }
  const waiting = (await readOrganisationRoles(ctx.db, organisation.id)).some((entry) => entry.changeStamp === null && entry.role.closedOn === null);
  const bodies = adapter.listBodies?.(organisation.token) ?? null;
  const answers =
    bodies === null
      ? [await ctx.client.get(adapter.listUrl(organisation.token), before?.etag === null || before === undefined || waiting ? {} : { "If-None-Match": before.etag })]
      : await postEach(ctx.client, adapter.listUrl(organisation.token), bodies);
  const answer = answers.find((candidate) => candidate.kind !== "ok") ?? answers[0] ?? { kind: "error" as const, message: "no request was made" };
  if (answer.kind === "not-modified") {
    return finish(ctx, organisation, before, "not-modified", { ok: true }, [], 0);
  }
  if (answer.kind !== "ok") {
    const reason = answer.kind === "error" ? answer.message.slice(0, 200) : answer.kind === "missing" || answer.kind === "stopped" ? `${answer.kind} ${answer.status}` : answer.kind;
    return finish(ctx, organisation, before, "failed", { ok: false }, [event(ctx, "source.failed", organisation, { reason })], 0);
  }
  let postings: readonly Posting[];
  try {
    postings = distinctPostings(answers.flatMap((each) => (each.kind === "ok" ? adapter.parseList(each.body, organisation.token) : [])));
  } catch (error) {
    if (!(error instanceof DoorError)) {
      throw error;
    }
    return finish(ctx, organisation, before, "unreadable", { ok: false }, [event(ctx, "source.unreadable", organisation, { reason: error.message.slice(0, 200) })], 0);
  }
  const stored = await readOrganisationRoles(ctx.db, organisation.id);
  const detailed = await withDetail(ctx, organisation, postings, stored, await readSeenPostings(ctx.db, organisation.id));
  const plan = planSource({ organisation, now: ctx.now, stored, takenSlugs: await readTakenSlugs(ctx.db), postings: detailed.postings, labs: ctx.labs });
  await applyPlan(ctx.db, organisation.id, plan);
  await recordSeenPostings(
    ctx.db,
    organisation.id,
    detailed.examined.filter((posting) => !admitted(organisation, posting, false, ctx.labs)).map((posting) => ({ sourceId: posting.sourceId, stamp: posting.changeStamp ?? "" })),
    ctx.now.slice(0, 10),
  );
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
