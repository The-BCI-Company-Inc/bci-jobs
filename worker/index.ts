import catalogueFile from "../data/organisations.json";
import { parseCatalogue } from "../src/core/catalogue.ts";
import { collect, type CollectContext } from "./collect.ts";
import { isDatabase } from "./database.ts";
import { requestBuild } from "./deploy-hook.ts";
import { recordEvent } from "./events.ts";
import { confirmLive } from "./live.ts";
import { isBucket, storeFromBucket } from "./object-store.ts";
import { makeClient, postRequest } from "./runtime.ts";
import { handleRequest, type ServeEnvironment } from "./serve.ts";

function serveEnvironment(env: Env): ServeEnvironment {
  if (!isDatabase(env.DB) || !isBucket(env.SNAPSHOTS)) {
    throw new Error("The DB and SNAPSHOTS bindings are not what the Worker expects.");
  }
  return { assets: env.ASSETS, db: env.DB, store: storeFromBucket(env.SNAPSHOTS) };
}

function collectContext(env: Env): CollectContext {
  const { db, store } = serveEnvironment(env);
  const hook = typeof env.DEPLOY_HOOK_URL === "string" && env.DEPLOY_HOOK_URL !== "" ? env.DEPLOY_HOOK_URL : null;
  return {
    db,
    store,
    catalogue: parseCatalogue(catalogueFile),
    makeClient,
    confirmLive: (now) => confirmLive({ db, assets: env.ASSETS, indexNow: env.ENVIRONMENT === "production" ? postRequest : null }, now),
    requestBuild: hook === null ? null : async (now) => recordEvent(db, await requestBuild(hook, postRequest, now)),
  };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, serveEnvironment(env));
  },
  scheduled(controller: ScheduledController, env: Env, context: ExecutionContext): void {
    context.waitUntil(collect(collectContext(env), new Date(controller.scheduledTime).toISOString()));
  },
};
