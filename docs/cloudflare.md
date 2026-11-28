# Cloudflare: how the site is served

Decision from `bci-web/study/system/decision-cloudflare.md`: the whole stack runs on Cloudflare. Nothing is deployed and nothing is enabled on an account; everything below was run locally with `wrangler dev --local` (wrangler 4.168, workerd 1.20261123, read 2026-11-28).

## Static assets or Worker-rendered pages

Chosen: **the site is static assets** (`assets.directory = ./dist` in `wrangler.jsonc`, served before the Worker runs), built from a snapshot of the data by `astro build`. The Worker beside it holds the Cron Trigger and the database; it serves a page only to pass an unmatched address back to the assets, which return the 404 page.

Why: the whole presentation layer is already static and measured (below), the link images are drawn at build time with satori and resvg (rewriting them to run per request in a Worker would be a second implementation of something that works), and the acceptance in T6 and T8 is about the numbers, not the shape.

What this costs, named plainly:

- A new snapshot reaches visitors only by a build and a deploy. The `pointer` table records which snapshot the live deployment was built from; moving a pointer alone changes nothing a visitor sees. The study's "release moves the pointer, revert moves it back in under 60 seconds" therefore becomes "release is a deploy, revert is Workers' version rollback" until a trial shows otherwise.
- The chain from a changed posting to a live page includes a full build. If the 100-trial test (study step S07) shows p95 over 15 minutes, the next lever is not rendering pages in the Worker but building only the pages whose roles changed (the link images dominate the build). Worker-rendered pages from the snapshot are the fallback after that, and need satori and resvg to run in a Worker.

## How a changed posting reaches visitors (chosen 2026-11-28)

1. Every five minutes the Cron Trigger runs `collect` (`worker/collect.ts`): it takes a lock (a row in `pointer`; a lock older than 14 minutes is taken over), reads each organisation that has not been read for 29 minutes (hosts in parallel, each host at one request per two seconds), runs the lifecycle, and writes roles and events to D1.
2. `publishSnapshot` builds the roles document, refuses a drop of more than a fifth in open roles, skips a document that differs only in confirmation times, writes `snapshots/<instant>.json` to R2 and moves the `published` pointer.
3. A published snapshot makes the Worker POST the Workers Builds **Deploy Hook** (`DEPLOY_HOOK_URL`, a Worker secret). Cloudflare skips duplicates while a build is queued.
4. The build (`pnpm snapshot:fetch`, then `pnpm build:production`, then `node workshop/check-dist.ts`) takes the current snapshot from the live Worker at `/snapshot.json` (public, uncached, with its key in `x-snapshot-key`), builds the static site, and deploys it. A build that fails any check deploys nothing, so the live site stays as it was.
5. The Worker's `fetch` serves `/snapshot.json`, answers `410` for a role the database says is closed (with the built page when there is one), and passes everything else to the assets. The next tick reads `/build.json` from the assets; when its `snapshotKey` equals the pointer, it records `snapshot.live` (with the seconds since publish) and pings IndexNow for the changed pages.

Done by an owner in the dashboard, once, at deploy time (acts on the account, not by an agent): connect this repository to the Worker for Workers Builds; leave the build command empty and set the deploy command to `pnpm exec wrangler deploy --env production` (the production `build.command` in `wrangler.jsonc` fetches the snapshot, runs the static checks, builds, and checks the built site, so a failing check stops the deploy); create one Deploy Hook for `main`; store its URL as the Worker secret `DEPLOY_HOOK_URL`. Deploy Hooks exist since 2026-04-01 (developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks, read 2026-11-28).

## What was measured (T6, T8), and what was not

| Measure | Result | Budget | How |
| --- | --- | --- | --- |
| First view at 2,000 roles (page, style, script, all roles, gzipped) | 77,971 B | 102,400 B | `node workshop/check-dist.ts` on a 2,000-role build |
| Largest role page, gzipped | 1,491 B at 2,000 roles; 1,955 B on the fixtures (longest text) | 12,288 B (real employer text reaches 6.3 KB; the door caps text at 28 KB so a page cannot pass the budget) | same |
| List file for 2,000 roles, gzipped | 58,904 B | unchanged | same |
| Script, gzipped | 9,453 B | 30,720 B | same |
| Full build at 2,000 roles (2,003 pages, 2,000 link images) | 3 min 1 s on an M5 Pro | 15 min for the whole chain | `astro build` on 2,000 synthetic roles, fixtures restored afterwards |
| Files in the deploy at 2,000 roles | 4,022 files, 82 MB | Workers assets limits are far above both | `find dist` |
| Served locally by the Worker plus assets | `/` 200, a role page 200, `/roles.json` 200, `/sitemap.xml` 200, `/og/index.png` 200, an unknown address 404 with the 404 page | | `wrangler dev --local` |
| Cron Trigger | two `/__scheduled` calls left two `collector.tick` events in the local D1 | | `wrangler dev --local --test-scheduled`, then `wrangler d1 execute DB --local` |

Not measured, because they need the account or the network: how long a Cloudflare build container takes for the same build (it will be slower than this laptop), deploy time, rollback time, edge availability, and whether Cloudflare-run fetches are accepted by the public feeds (the first thing study step S07 must show).

## Where things are

- `wrangler.jsonc`: top level is local (`bci-jobs-local`, no route); the `production` environment is the Worker `bci-jobs` on the `bci.jobs` custom domain, whose build command runs `pnpm check` and then `pnpm build:production` (which sets `ENVIRONMENT=production`, refusing drawn roles).
- `worker/`: the Worker entry, the tick-only collector, typed database reads and writes, and `migrations/` (roles, events, pointer).
- `worker-configuration.d.ts`: generated from `wrangler.jsonc` by `pnpm exec wrangler types --strict-vars=false` on every check; ignored by git.
- R2 is not bound yet: nothing writes to it until the collector produces a snapshot.
