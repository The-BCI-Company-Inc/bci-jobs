# bci.jobs

The whole-field brain-computer-interface jobs board and open dataset, "Maintained by bci.inc". A static Astro site: the list, one page per role, a link image per address, a sitemap, and one JSON file of all open roles that the browser loads once and filters itself.

Where things are: `PARTS.md` (what each folder holds and may import, generated from `parts.json`), `PLAN.md` (the build checklist; `pnpm plan` prints its state). Commands: `pnpm check` runs everything (it is also the commit hook, the edit hook and the first step of the production build in `wrangler.jsonc`), `pnpm dev` serves the site, `pnpm generate` rewrites generated files.

## What no check holds yet

Each line here is a gap. When a check can hold it, write the check and delete the line.

- The look is light only: white page, near-black text, Inter, one centred column (list page up to 968 px, role page 680 px). No dark mode and no theme switch. The interface checker from the interface-craft skill is not wired in.
- Header is only the wordmark and a Subscribe button. Footer is "Maintained by bci.inc" (bci.inc linked), centred, 12 px grey, no rule, and pinned to the window's bottom edge on a short page. The role page has no endorsement paragraph and no "Report a problem".
- A role's description is a list of heading, paragraph and list blocks, plain text only; an employer's html enters only through `toBlocks` in `src/core/html-door.ts`, and the role page renders blocks as escaped text (a check refuses `set:html` and `innerHTML` there). No `JobPosting` markup. One organisation's text is removed with `pnpm text:remove -- --org <id>`. A role page is held to 12 KB gzipped.
- Roles reach the site only through `src/data/source.ts`. The data system replaces that one module; do not design the data model here.
- The platform is Cloudflare (docs/cloudflare.md): the site is static assets, `worker/` is the collector's Worker (Cron Trigger every 5 minutes, D1). Nothing is deployed and nothing is enabled on an account: work runs under `wrangler dev --local`. `worker-configuration.d.ts` is generated from `wrangler.jsonc` by `pnpm exec wrangler types --strict-vars=false` (a check step runs it) and is never committed or edited. The collector fetches nothing yet; the first fetching module will be the one that may use `fetch` in `worker/`.
- Sending is an act in the owner's name. `src/adapters/subscribe.ts` returns success locally and sends nothing. Do not add a send call, a stored address or a third-party request.
- Every visible change is looked at in a browser of your own at 1280 px and 390 px, beside the prototype, before it is handed back. Green checks say the parts work, not that the whole is right.
- The role page is layout B from board 11: back-only bar, title block, a Level, Pay and Function strip, one Apply, description rows. Do not add a footnote, listed or confirmed lines, a second Apply or a small Apply in the bar, and do not bring back position or previous and next. `pay` is an optional field added only so the strip exists; the data system owns the real model.
- A fixture's drawn text is marked `drawn: true` and never labelled on the page; the production build (`ENVIRONMENT=production`, set by `pnpm build:production`, which `wrangler.jsonc`'s production build runs after `pnpm check`) refuses any role that carries it. The two drawn descriptions are on roles marked drawn; keep real employer text out of the fixtures.
