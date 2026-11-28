import catalogueFile from "../data/organisations.json";
import shadowChannelsFile from "../data/shadow-channels.json";
import labsFile from "../data/labs.json";
import registrySourcesFile from "../data/registry-sources.json";
import { parseLabs, parseRegistrySources } from "../src/core/registry.ts";
import { parseChannels } from "../src/core/shadow.ts";
import { parseCatalogue, parseDocumentedApis } from "../src/core/catalogue.ts";
import { vendorOrigin } from "./adapters/vendor-hosts.ts";
import { collect, type CollectContext } from "./collect.ts";
import { isDatabase } from "./database.ts";
import { requestBuild } from "./deploy-hook.ts";
import { recordEvent } from "./events.ts";
import { confirmLive } from "./live.ts";
import { sendDigests } from "./digest.ts";
import { isBucket, storeFromBucket } from "./object-store.ts";
import { isEmailSender, isLimiter } from "./outgoing.ts";
import { buildDatasets } from "./datasets.ts";
import { runWatchdog } from "./watchdog.ts";
import { DATASET_CRON, DIGEST_CRON, REGISTRY_CRON, SHADOW_CRON, WATCHDOG_CRON } from "./schedule.ts";
import { loadLabs, runRegistry } from "./registry.ts";
import { runShadow, sha256Hex } from "./shadow.ts";
import { makeClient, postRequest } from "./runtime.ts";
import { recordVisit } from "./analytics.ts";
import { SEARCH } from "./search.ts";
import { handleRequest, type ServeEnvironment } from "./serve.ts";

function serveEnvironment(env: Env): ServeEnvironment {
  if (!isDatabase(env.DB) || !isBucket(env.SNAPSHOTS)) {
    throw new Error("The DB and SNAPSHOTS bindings are not what the Worker expects.");
  }
  const mail = isEmailSender(env.EMAIL) && isLimiter(env.SUBSCRIBE_BY_ADDRESS) && isLimiter(env.SUBSCRIBE_BY_EMAIL) && typeof env.MAIL_SECRET === "string" && env.MAIL_SECRET !== ""
    ? { db: env.DB, sender: env.EMAIL, secret: env.MAIL_SECRET, byAddress: env.SUBSCRIBE_BY_ADDRESS, byEmail: env.SUBSCRIBE_BY_EMAIL, assets: env.ASSETS, now: () => Date.now() }
    : null;
  const store = storeFromBucket(env.SNAPSHOTS);
  return { assets: env.ASSETS, db: env.DB, store, mail, labs: () => loadLabs(store, parseLabs(labsFile)) };
}

function collectContext(env: Env): CollectContext {
  const { db, store } = serveEnvironment(env);
  const hook = typeof env.DEPLOY_HOOK_URL === "string" && env.DEPLOY_HOOK_URL !== "" ? env.DEPLOY_HOOK_URL : null;
  const catalogue = parseCatalogue(catalogueFile);
  const documented = new Set(parseDocumentedApis(catalogueFile));
  const documentedApiHosts = new Set([...catalogue.filter((entry) => documented.has(entry.vendor)).map((entry) => new URL(vendorOrigin(entry.vendor, entry.token)).host), new URL(SEARCH.url).host]);
  const exaKey: unknown = Reflect.get(env, "EXA_API_KEY");
  return {
    db,
    store,
    catalogue,
    makeClient: () => makeClient(documentedApiHosts),
    labs: () => loadLabs(store, parseLabs(labsFile)),
    leads: true,
    searchKey: typeof exaKey === "string" && exaKey !== "" ? exaKey : null,
    confirmLive: (now) => confirmLive({ db, assets: env.ASSETS, indexNow: env.ENVIRONMENT === "production" ? postRequest : null }, now),
    requestBuild: hook === null ? null : async (now, key) => recordEvent(db, await requestBuild(hook, postRequest, now, key)),
  };
}

export default {
  fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const served = serveEnvironment(env);
    return handleRequest(request, { ...served, record: (visit) => { context.waitUntil(recordVisit(served.db, visit, new Date().toISOString().slice(0, 10))); } });
  },
  scheduled(controller: ScheduledController, env: Env, context: ExecutionContext): void {
    const at = new Date(controller.scheduledTime).toISOString();
    if (controller.cron === DATASET_CRON) {
      const { db, store } = serveEnvironment(env);
      context.waitUntil(buildDatasets(db, store, parseCatalogue(catalogueFile), at));
      return;
    }
    if (controller.cron === SHADOW_CRON) {
      const { db, store } = serveEnvironment(env);
      context.waitUntil(runShadow({ db, store, channels: parseChannels(shadowChannelsFile), makeClient: () => makeClient(new Set()), hash: sha256Hex }, at));
      return;
    }
    if (controller.cron === REGISTRY_CRON) {
      const { db, store } = serveEnvironment(env);
      const sources = parseRegistrySources(registrySourcesFile);
      const hosts = new Set([sources.europePmc, sources.nih, sources.nsf].map((source) => new URL(source.url).host));
      context.waitUntil(runRegistry({ db, store, sources, seed: parseLabs(labsFile), makeClient: () => makeClient(hosts) }, at));
      return;
    }
    if (controller.cron === WATCHDOG_CRON) {
      const { db } = serveEnvironment(env);
      const owner: unknown = env.OWNER_EMAIL;
      context.waitUntil(runWatchdog({ db, sender: isEmailSender(env.EMAIL) ? env.EMAIL : null, owner: typeof owner === "string" && owner !== "" ? owner : null, now: at }));
      return;
    }
    if (controller.cron === DIGEST_CRON) {
      const { mail } = serveEnvironment(env);
      const digestFlag: string = env.DIGEST_ENABLED;
      context.waitUntil(
        mail === null
          ? recordEvent(env.DB, { at, kind: "digest.not-configured", roleId: null, detail: {} })
          : sendDigests({ db: mail.db, sender: mail.sender, secret: mail.secret, enabled: digestFlag === "true", postalAddress: env.POSTAL_ADDRESS, now: at }),
      );
      return;
    }
    context.waitUntil(collect(collectContext(env), at));
  },
};
