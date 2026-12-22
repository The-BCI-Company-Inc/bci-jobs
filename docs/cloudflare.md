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

## Feeds read from a Cloudflare Worker (2026-11-28)

`node workshop/check-feeds-from-worker.ts` deploys a probe Worker to the BCI account, makes it read every organisation's list once through the polite client, prints the table, and deletes the Worker. Result: **26 of 26 sources answered** (Greenhouse 8, Lever 2, Personio 4, BambooHR 2, Breezy 1, Ashby 9), 436 listed roles in all. Two things the first try taught:

- Workable's host (`apply.workable.com`) answered 429 to the Worker twice in a row, though it answers a laptop. The client stops on 429, so Workable is not read from a Worker; its only organisation (Myndlift) listed no jobs, so it was removed from the table rather than left failing. The Workable adapter stays for a later try.
- A new `workers.dev` name is cached as not found by the local resolver for a long while after the first lookup; the check resolves through 1.1.1.1 and calls the Worker with `curl --resolve`.

## Build minutes, and what a failed build does

Workers Builds includes 6,000 build minutes a month on Workers Paid, then $0.005 a minute (figures given 2026-11-28). Three guards keep the use low (`worker/build-gate.ts`, each proved by a planted mistake):

1. A build is requested only for a snapshot that differs from the published one in what is shown (confirmation times alone never count), and never twice for one snapshot.
2. At least 15 minutes between requests (5 after a failed request), which is the promise made for a changed posting.
3. At most 36 requests in any 24 hours.

| Case | Build time | Builds a month | Minutes a month |
| --- | --- | --- | --- |
| Measured on Cloudflare (2026-11-28, 365 roles, 369 pages): push to deployed, with the build running only fetch, the fast static checks, the build and the built-site check | about 1 to 1.5 min: deployments created 1 min 2 s and 1 min 38 s after two pushes, and a Deploy Hook request at 18:45:42 was live by 18:47:00 (78 s at most) | at most 1,080 (36 a day) | about 1,800 at most (at 2 min a build) |
| Worst case, 2,000 roles (3 min 1 s measured on an M5 Pro) plus 1 min for install and fetch on Cloudflare | 4 min | 1,080 | 4,320 |

A production build reads the live snapshot, so data that a local `pnpm check` never sees can stop it (the three builds after 2026-11-28 failed because two academic roles with closing days met a rule written when none had one). To see what it will do before pushing, run the production chain by hand: `pnpm snapshot:fetch && pnpm check:build && pnpm build:production && node workshop/check-dist.ts`; after a push, `gh api repos/<owner>/bci-jobs/commits/<hash>/check-runs` says whether the build passed.

A source that answers "not modified" is not read again, so a role keeps the tags it was given until the vendor changes it. The collector therefore keeps a signature of the rules that tag a role (the function, level and modality rules and the position rules) in the `sources` table under the name `rules`; when it differs from the current rules, every source's marker is forgotten once and every source is read in full again, so a change to a rule reaches every role within a few hours without anyone clearing anything.

The first hook builds failed, and cost 2 min 34 s and 3 min 13 s each: the production build ran the whole test suite, and two lint-running tests passed their 5 s limit on the slower container. The production build now runs `pnpm check:build` (types, generated files and wiring: no lint, no tests, which run before every commit), and tests have a 60 s limit. The worst case stays under the 4,500-minute line set for this guard; if the measured time grows past it, the lowest-cost lever is raising the gap between builds.

If a build fails (any static check, the snapshot fetch, the built-site check, or the deploy), nothing is deployed and the last good deploy keeps serving. The pointer has moved, so the next request cannot be made for that snapshot (it is marked requested); the stale-collector alert (step G) fires when a published snapshot has not become live within 60 minutes, which is how a failing build is noticed. Fixing the cause and pushing a commit starts a build from the git connection.

A build that fails in about 6 seconds with "build token that belongs to a user who has left your organization" never reached our code: the Builds API token is tied to the person who created it, and it dies when that person leaves the organisation or revokes it. It happened on 2026-12-22 (every hook build had failed since 2026-11-28, so the live site served the 28 November list for 24 days; the `not-live` alert mailed every few hours and its link, the status page, did not say why). To fix it: Workers & Pages, `bci-jobs`, Settings, Builds, API token, Create new token, Save, then Retry build on the latest failed build under Deployments. Create the token as the owner who will stay, and check Builds, API token after anyone leaves the organisation.

Dashboard click-path (the owner does these once; an agent never does):

1. Workers & Pages, the Worker `bci-jobs`, Settings, Builds, Connect. Choose GitHub, install Cloudflare's GitHub app on the organisation (a permission grant for the owner to give), select the repository `The-BCI-Company-Inc/bci-jobs`, production branch `main`.
2. Build command: empty. Deploy command: `pnpm exec wrangler deploy --env production`. Root directory: repository root.
3. Settings, Builds, Deploy Hooks, Create: name `snapshot`, branch `main`. Copy the URL once.
4. Store the URL as the Worker secret: `pnpm exec wrangler secret put DEPLOY_HOOK_URL --env production` (paste the URL).
5. Set the second secret the same way: `MAIL_SECRET` (a long random value, for example `openssl rand -hex 32`).

## Where a role's text comes from

| Vendor | Text route | Notes |
|---|---|---|
| Greenhouse | one detail request per role (`/v1/boards/<token>/jobs/<id>`) | at most 120 a run; a source that answers "unchanged" is still read in full while any role waits for its text |
| BambooHR | one detail request per opening (`/careers/<id>/detail`) | also gives the true posting date and the pay |
| Ashby, Lever, Personio, Breezy | in the list itself | no extra requests |
| Workable | in the list itself | not read from a Worker today (it answers 429) |

A role has text unless its detail request failed or is waiting for the per-run limit; both are retried on the next run. A vendor with no text route at all is listed here with its reason; there is none today.

## Modality

A role's modality is the one its title states (intracortical, ECoG, EEG, ultrasound, endovascular); when the title states none, it is the organisation's own (`modality` in `data/organisations.json`, set only where the organisation's own site or another primary source names one technology, with that page and the day it was read beside it in `modalitySource`; the table refuses a modality without its page), and the role record says which (`modalityBasis`: `title`, `organisation` or `none`). An organisation whose technology is several, is not named by a primary source, or fits none of the labels has no modality, so its roles stay "Not stated" rather than guessed. Checked and left unset on 2026-11-28: Echo Neurotechnologies (its site names no technology), Neuroelectrics (scalp EEG and scalp stimulation both), INBRAIN (a cortical film, no source says surface or penetrating), CoMind (optical blood-flow sensing) and Subsense (nanoparticles read optically).

## Migrations ship with the build

Workers Builds runs only `wrangler deploy`, so a Worker that needs a new table would go live before the table exists. The production build command ends with `wrangler d1 migrations apply --remote`, which is idempotent and runs before the deploy; if the build token cannot apply it the build fails and the old Worker stays up. `pnpm release` applies them too.

## Counting visits (no cookie, no address kept)

Two counts, neither with a cookie. Cloudflare Web Analytics injects its beacon into HTML at the edge (so no answer may say `no-transform` or set a content policy that blocks `static.cloudflareinsights.com`; a test and the live check hold that). The Worker keeps its own daily counters in D1 (`visits`: day, kind of address, country, kind of visitor, count) for what a beacon cannot see: data files, role JSON and markdown, llms.txt, the sitemap, crawlers and agents. The visitor's address and browser string are never stored, only the kind (browser, a named crawler, any other crawler, a script, other). The Worker sees only the addresses in `run_worker_first` (home, role pages and their twins, the list, llms.txt, sitemap, robots, data files); scripts, styles and images are served by the asset layer and are not counted, which keeps the Worker out of the path of every static file. /status shows the totals.

## Academic shadow capture

A daily Cron (04:30 UTC) reads each channel in `data/shadow-channels.json` once through the conduct rules (2 s per host, robots, a 403 or 429 stops that host for the run). It publishes nothing. Per channel it keeps one `shadow_reads` row a day and one `shadow_items` row per item that looks like BCI work, with the day it was first seen; the raw body goes to R2 under `shadow/academic/<day>/` only when its hash changed. An R2 lifecycle rule (`shadow-raw-bodies`, prefix `shadow/`, 90 days) trims the bodies, so the bucket never fills. /status shows how many channels were read and how many stopped.

## www.bci.jobs

A second Worker, `bci-jobs-www` (`wrangler.www.jsonc`, `worker/www.ts`), owns the host `www.bci.jobs` as a custom domain, which makes Cloudflare create the proxied DNS record itself. It answers a 301 to the same path on bci.jobs and refuses any other host. It never changes, so Workers Builds does not deploy it; `pnpm release` does. The Wrangler login has no DNS or redirect-rule scope, which is why this is a Worker and not a rule.

## Release, rollback and the live check

- `pnpm release` refuses a dirty tree, a HEAD that is not on origin/main and a failing `pnpm check`; creates the D1 database and R2 bucket if they are missing, applies migrations to the remote database, and runs `wrangler deploy --env production` (whose build fetches the published snapshot, runs the static checks, builds and checks the site). The account is pinned in `wrangler.jsonc`, so it can only reach the BCI account.
- The first deploy only: `pnpm release --bootstrap`. There is no snapshot to build from yet, so it deploys a placeholder page and writes the Worker's first secrets from a file it removes afterwards (`MAIL_SECRET` random, `DEPLOY_HOOK_URL` and `OWNER_EMAIL` empty until set with `wrangler secret put ... --env production`). Without `--bootstrap`, a missing snapshot stops the release; with it, an existing snapshot stops it.
- `pnpm rollback [version-id]` moves production back to the previous Worker version (or the one named); the static pages roll back with it.
- `pnpm check:live` compares the live site with its published snapshot: the built key equals the published key, the live list has the same open count, a role page is within its size budget, a closed role answers 410, the home page, robots.txt, sitemap.xml, llms.txt and /status answer, the sitemap lists every open role, and the 95th percentile of the recorded seconds from publish to live is within 900 (judged once there are 20 publishes). A page the laptop cannot resolve (a new name stays cached as absent for a while) is read through 1.1.1.1.
- The test that a changed posting appears within 15 minutes is measured on real changes (the `snapshot.live` events, visible in `/data/events.jsonl`), not by planting a fake board on the live site.

## Who hears when something is wrong (no analytics, no outside account)

A second Cron Trigger, every 15 minutes, runs `worker/watchdog.ts` and emails the owner at `OWNER_EMAIL` (a secret, never in the repository) from weekly@bci.jobs. Three things count:

| Problem | Rule | Repeats |
|---|---|---|
| Stale collector | no `collector.finished` in the last 20 minutes (or never) | once a day while it lasts |
| Held closing | a `gate.held` (one source closing over a fifth of its roles) or `publish.held` (a fall of over a fifth in open roles) in the last 24 hours | once per held event |
| Published but not live | the current snapshot was published over 60 minutes ago and has no `snapshot.live` event | once per snapshot |

A send that fails is retried on the next run. With no owner address or sender configured, the problem is recorded once as `watchdog.not-configured` and mailed when the secret is set. `/status` shows the same facts publicly, with no secret in them, and is `noindex`.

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

## Academic lab registry

A weekly Cron (Wednesday 05:00 UTC) refreshes the registry of research groups in brain-computer interfaces. The first run starts from the study's 594 seed labs in `data/labs.json`; the registry after each run lives in R2 as `registry/state.json` (labs, candidates with one paper so far, and the day each source was last read to the end). Three sources, whose addresses and queries are data in `data/registry-sources.json`: Europe PMC (papers since the last run, GET with a cursor), NIH RePORTER (grants started since the last run, the one POST the conduct client makes) and NSF Awards (GET). These are documented APIs, so robots.txt is not asked, and the 2 s gap, the User-Agent and the stop on a 403 or 429 still apply. A lab is a last author with at least two papers at one institution (rule A), or a principal investigator on a grant (rule B), or both (A+B). A source that did not answer to the end keeps its window, so next week reads it again; /status does not show it, the `registry.refreshed` event names the sources that failed. The result is served as open data at `/data/labs.csv` (R2 key `datasets/labs.csv`), same licence as the other files. A seed name that the repository's refused-words check would catch is written surname first with initials, which gives the same person key. OpenAlex is not read yet; it joins only when `OPENALEX_KEY` is set.

## Academic feeds

Two readers feed academic roles through the same collector, door and conduct rules as the company boards; their catalogue entries have `kind: academic`, `cadence: daily` (read once in 23 hours) and are told apart by two fields. `admission` says what is listed: `company` lists every posting (the Job Bank is vetted by the Society), `registry` lists a posting only when it names a principal investigator of an admitted lab at that institution, or has a strict BCI word in its title, or three in its text (UC Recruit: 10 campuses, about 2,000 postings a day, about 2 listed). `window` says when a role ends: `full` (the feed lists every open posting, so two misses close it, as for companies) or `recent` (the feed shows only the latest posts, so a role ends at its closing date or 90 days after it was listed, never because it left the feed). The institution of a Job Bank post is read from its title (after a dash, after "at the", or the university named in it); every institution that has no catalogue entry gets an organisation in the published document, so the file still reads back. A campus that answers 429 is stopped, an event says so, and it is not asked again for 23 hours. The two UC campuses whose servers did not answer from the maintainer's machine stay in the list: a failed read is an event, not a defect. The registry the admission reads is the one in R2 (`registry/state.json`), or the seed before the first weekly run.

## Academic boards through their markup

`jobs.ac.uk` and `AcademicTransfer` are read as catalogue entries with the vendor `jsonld`, daily, admitted by the registry rule. The list is the board's sitemap (data/board-hosts.json holds the two addresses, how a job address gives its number and its slug, and the hosts that are never read: one whose terms forbid copying, two whose robots.txt refuses us; a program refuses a board on that list). Only addresses whose slug names brain, neuro, BCI, EEG, interface, prosthesis or decoding become candidates (jobs.ac.uk: 37 of about 1,850; AcademicTransfer: 17). A candidate is opened for its schema.org JobPosting markup (found at the top of the page, in a list, or inside a web page), at most 30 pages per board per run; the title, employer, place, closing date and text come from the markup. A page that does not pass the admission rule is remembered in `seen_postings` with the sitemap's change stamp and is not opened again until that stamp changes, so the pages left over by the limit are opened on the next runs and a rejected page costs one request once. A role that is kept and not opened again is carried from what is stored.


## Academic Workday tenants

Ten institutions whose groups work on brain interfaces run their hiring on Workday; each is a catalogue entry with the vendor `workday`, daily, admitted by the registry rule, window `recent` (the search shows the openings that match, not the whole board). `data/workday-tenants.json` holds the five search terms and, for each tenant, its origin and site name. The search is the tenant's own jobs API, the one its public careers page calls: one `POST` per term, twenty results each, so a tenant costs five requests and at most twenty opened pages a day through the same conduct rules (2 seconds apart, robots read, a 403 or 429 stops the host, any other error ends that tenant's searches). An opening found by two terms is read once. The list gives the number, title and place; the posting's own data gives the text, the place and the day it was posted. A posting that does not pass the admission rule is remembered in `seen_postings` and not opened again until it changes. Adding a tenant is a line in the data file and a line in the catalogue; a host that is not a Workday origin is refused.

## One opening seen twice

Every source keeps its own role rows; the merge happens when the document is built, for academic roles that are open (a company role is never merged, a closed role is left as it is). Two roles are one opening when, in this order: their apply addresses are the same once tracking parameters, the language or `www` part of the host, the closing slash and the fragment are dropped (`address`); or, at the same institution, the number in one role's id (five characters or more, with a digit, as a whole word) is in the other's address or text (`reference`); or, at the same institution, with the same position and lab where both state one, listed within 21 days of each other, their titles share at least three words and at least 70% of all their words once stop words are dropped (`title`). Anything else is two roles: two different topics in one lab share too few words, the same title at two institutions fails the first test, a role that is nine weeks later is a different post. The shown role is the earliest sighting (its id, its slug, its day, so the page address never moves when a later sighting arrives), with the apply address and text of the best source (the employer's own system, then a board, then the Job Bank) and the soonest closing date. Each hidden sighting is kept in the `sightings` table with the role it went into and the reason, and the first time it is hidden (or hidden again under another role) one `role.seen-again` event says so. Nothing about sightings is printed on the site. A rule that merges only on proof can miss: a posting repeated in another language with no shared address or number stays two roles, which costs a glance, where a wrong merge would hide a real opening.

## The lab door

A lab posts one academic role at `/post/` (no link to it from the site, `noindex`, not in the sitemap). The form is the title, the kind (Postdoc, PhD, Faculty, Staff), a university email address, the lab, an optional closing date, where to apply and the description pasted as plain text (paragraphs; `- ` lines are a list; `# ` is a heading). The institution is never typed: it comes from the email's domain, looked up in `data/university-domains.json` (the open list of universities and their domains, MIT licence, fetched 2026-11-28; read at build time, no network at run time) with `bci.inc` added as the owner's own domain; a host matches a listed domain when it is that domain or a subdomain of it, so `med.northwestern.edu` is Northwestern and `northwestern.edu.example` is nobody. A free mail address, a lookalike or an unlisted domain is refused before anything is sent.

`POST /api/post` checks the form, then three limits: 3 posts an hour per address and 10 a day per university (counted in D1 from `lab_posts`, which holds a hash of the address and never the address), and the same two rate limiters the weekly email uses. It sends one email from weekly@bci.jobs holding two links, a confirmation (valid one day, one use) and a removal (valid 200 days). Opening the confirmation shows a button; pressing it applies the admission rule everywhere else uses (a lab of the registry, strict words in the title, or three in the text): a role that passes is written as a role of the organisation `lab-door` (listed on the next collector tick, published within minutes, built with the next site build); one that does not is kept as `held`, not listed, and its removal link still works. The apply link must be on the university's own domain or on a short list of applicant systems (Interfolio, Workday, Taleo and a few more, in the data file); a shortener is refused with its own message; an email address on the university's own domain is accepted and becomes a `mailto:` apply, followed through `/out/` like any other. The removal page deletes the role and the stored text and keeps only the address, which answers 410. A post ends at its closing date or 90 days after it is confirmed, whichever is first (the collector closes it on its next tick), and then reads as closed like any role. Nothing a lab types is run: the description is escaped and passed through the same blocks door as every posting.

Limits that are defaults and not measured: 3 an hour, 10 a day, one day to confirm, 200 days to remove. A lab that posts does not yet join the registry (the canvas says it should); that is not built.

## Mailing lists give leads, not roles

`data/lead-lists.json` names two public list archives: comp-neuro (HyperKitty, one month page of up to 100 threads, with the opening text of each post on it; the month before as well in the first five days of a month) and eeglablist (Pipermail, the year's index by date, only its newest 150 messages, newest first; each message whose subject offers a position is opened, at most 15 a run). Each is read once a day through the same conduct rules. A post becomes a row of `leads`: `skipped` (its title is an event or it offers no position, or it holds none of the brain interface words: BCI, brain-computer interface, neuroprosthesis, intracortical, neural interface or decoding, ECoG, brain implant, implant, neurotech, intracranial, paralysis), `no-link` (a position with no link in it), `link-refused` (its link is not at a university on the list or at an applicant system; the host is kept in `reason`), or `link`. A link wrapped by a mail security service is unwrapped first (eeglablist wraps every link). A `link` lead whose post is more than 90 days old is rejected without a request; any other is read once a day, newest post first, at most 10 pages a run, three tries: the page's JSON-LD posting or its text and title, the employer from the posting or from the university the page's host belongs to, then the admission rule on the page's full text; it is `listed` as a role of the organisation `leads` (apply address: the page; day: the post's day, never a future one; closing date: the posting's or the one the text states), or `rejected` with the reason, or `failed` after three unreadable tries. A lead role ends like any recent role: at its closing date or 90 days after listing. The same opening seen on a board is merged by its address or by the number in it.

What the saved posts did: of the 8 comp-neuro threads in the fixture (the three strict openings of the study and five others) 3 became leads and 5 were skipped (workshops, seminars, a call for abstracts, one position with no brain interface word): Prague has no link (apply by email), Technion links the lab's own site (not a university host), Radboud links AcademicTransfer and is read and rejected by the admission rule (it says "brain implants", not a strict word; the same board role, if listed some other way, is not hidden by it). None of six eeglablist messages is about a brain interface. Posts that give only an email or a personal site stay leads: the lab door is how those labs get listed.

## Lab pages are watched, weekly

`data/lab-pages.json` lists lab and group pages (address, lab name, institution); the table `lab_pages` holds them and what is known of each. The file is the study's pages that had an opening the day they were read: 14 lab and group pages and 19 postings on institutions' own sites (a posting page is watched the same way: it is listed on the first read, and when it has been gone three weeks running its role is closed); the registry names about 595 labs but holds no address for a lab's page, so the rest come in only through `addLabPage` (the scheduled search and the lab door are the callers meant for it). A page taken out of the file stops being watched; a page added another way is kept.

Each collector run reads at most 20 pages whose last check is a week old (or never), oldest first, through the same conduct rules (2 s a host, robots, a 403 or 429 stops the host for the run). The page's text, with scripts and styles removed, is hashed; the hash is kept, never the text. The first read and any later change of the hash is a `labpage.changed` event. A changed page with one of the brain interface words in it opens a lead in the list `labpages` (one lead per page, opened again on each change); a change with none of those words adds nothing. The lead is read in full by the same step as a list's lead, with two differences: the institution and lab name come from the file (the page is a lab's, not a posting), and the page's text must also state an opening (we are hiring, positions are open, apply by, to apply) and not say there is none (no open positions, not hiring, positions filled), because a lab page names its principal investigator, which alone would admit it. A page that passes is listed as a role of the organisation `leads` titled "Open positions: <lab>", with the page as its apply address; when the same page changes again the role is updated under the same address, and when it stops stating an opening or is gone the role is closed.

Three failed reads (or three not-found) in three weeks mark a page `failed` (tried again after 27 days) or `gone` (not read again). The lead step now retries an unreadable page at most once in 23 hours, so three tries are three days whatever the cron does.

## What rules read from prose

`src/core/extract.ts` reads four things from a post or a page and says which it could not find: the kind of position, the closing date, the place and the address to apply to. The kind is the title's (`positionOf`), else the sentence that offers the position ("seeking", "hiring", "available" and so on), never a word elsewhere in the post. The closing date is a date after a closing label; a date without a year is the next such day after the post's own day, and is missing when the post's day is not known. An address is read as written, as `name(a)domain` (HyperKitty's form), `name [at] domain`, or `first.last at domain`; addresses of lists and robots are left out; the one beside the words about sending or applying is the apply address, a lone address is taken, two with no such words are not guessed between. A place is read only where it can be checked by the parser the role pages use (`parsePlaces` must call it an address): a city and a bracketed country in the title, a city and country at its end, a city and country in brackets at its end, or a `Location:` line; a university or institute name, a bare acronym and a phrase in quotation marks are refused as cities. A lead's role takes the place, the kind and the date from the page when the page's own markup gives none, and the `lead.listed` event lists what stayed missing.

What it did on the 145 job posts the study read (131 comp-neuro threads as the month page shows them, up to 2,400 characters each, and 14 eeglablist messages; addresses replaced by example ones in `fixtures/academic/extract-posts.json`): kind 133 (92%), a contact address 59 (41%), a closing date 17 (12%), a place 14 (10%). The study's own loose count of 62% for a date and 25% for an address counted any date-like words and missed the `(a)` form; a closing date is stated in fewer posts than that, and the place almost never in a form that can be trusted. Every match was read and found right; what the posts do not state is missing.

## Scheduled web search

`data/search-queries.json` holds the search service's address, how many results to ask for (20), how far back (100 days), 12 queries (the study's lab-announcement queries in English, German, French, Dutch, Italian and Spanish) and the hosts never read (social networks, aggregators, listing sites). The collector asks at most 3 queries a run, each query once a week, with `Authorization: Bearer` set from the Worker secret `EXA_API_KEY`; without the secret it asks nothing and records `search.not-configured` once a day. A hit whose host is not refused and whose address is not a file becomes a lead in the list `search` (the hit's published day, never a future one) and is read by the same step as every other lead: the page is fetched through the conduct rules, its employer comes from its posting or from the university its host belongs to (a lab's own site that names no institution is rejected with that reason), and it is listed only if the admission rule passes on its full text and the page states an opening. The snippet is never listed. A refusal (403 or 429) from the service stops the run's remaining queries; they are asked in the next run.

The key is the Worker secret `EXA_API_KEY` (production); without it the run records `search.not-configured` once a day and asks nothing. The month's searches (every `search.asked` and `search.failed` event since the 1st) are counted from the events themselves, and past 2,000 (the free tier) nothing is asked: the day is told once with a `search.capped` event, and the next month asks again. The first live run (2026-11-28) answered 3 queries a run, as the documentation said.

## The funding signal

Every weekly registry run records one `award.started` event for each grant it reads that has a start day (the investigator, the institution, the start day; the grants are public records, so the events are in the open events dataset with the `award.` prefix). A role's posting day is its `listedOn` in the open roles dataset; a role belongs to a registry lab when it is at the lab's institution and its title or lab names the investigator's surname. `node workshop/funding-signal.ts` reads the three open files and prints, for labs whose award started at least 180 days ago, the share that posted within 180 days of the start, beside the share of labs with no new award that posted in their first 180 days of observation. It says "not answerable yet" until 365 days of award starts and 20 labs old enough to count have been kept, and so cannot be read as an answer before then.
