# bci.jobs build plan

The whole-field brain-computer-interface jobs board and open dataset, maintained by BCI.INC. This page is the build checklist. `pnpm plan` runs each step's "Done when" commands and prints the step done or open; it also ticks the boxes below, so a box is ticked only when a program says so. A step is finished only when it is live and was seen working there: landing its code is not enough.

Product spec and the owner's words: `bci-web/SPEC.md` in the BCI studio. Design: canvas boards 7 to 11 and the prototype `bci-web/prototype/bci-jobs.html`. The data pipeline and the data model are designed apart (`bci-web/study/system/`); this repository only reads roles through one seam, `src/data/source.ts`.

Each step: the problem, what makes it done (commands in backticks), and the paths it touches.

- [x] 1. Language, strictest settings, one command, three wires
  - Problem: agents copy the nearest example, so the first files must be right and every later file checked.
  - Done when: `pnpm check:static`
  - Scope: `tsconfig.json`, `src/core/tsconfig.json`, `eslint.config.mjs`, `workshop/`, `.githooks/`, `wrangler.jsonc`, `.claude/`
- [x] 2. Repository rules as checks, each proved by a planted mistake
  - Problem: a rule written as a sentence loses to the nearest example.
  - Refused today: comments, casts, `any`, non-null assertions, inline rule disabling, raw `fetch`, `child_process` and `process.env` outside their one module, files read outside their one module, tests that read source text, a third-party host, a cookie or browser storage, machine names, accounts and email addresses, a hand edit to a generated file.
  - Done when: `pnpm exec vitest run tests/rules.test.ts tests/repository-rules.test.ts`
  - Scope: `eslint.config.mjs`, `workshop/rules.ts`, `tests/`
- [x] 3. Parts table, import check and generated notes
  - Problem: the code's map must be data and its arrows checks, or imports drift.
  - Done when: `node workshop/generate.ts --check` `node workshop/check-repository.ts`
  - Scope: `parts.json`, `workshop/parts.ts`, `workshop/generated.ts`, every `_PART.md`
- [x] 4. Filter and count module, ported from the prototype
  - Problem: search, filters and live counts must give the same answers as the prototype and answer in under 100 ms at 2,000 roles.
  - Done when: `pnpm exec vitest run tests/core/filter.test.ts`
  - Scope: `src/core/filter.ts`, `src/core/query.ts`, `tests/core/filter.test.ts`
- [x] 5. Static site from fixtures: list, role pages, link images, sitemap, robots
  - Problem: a site that looks and behaves like the prototype, built from the fixtures file.
  - Done when: `pnpm exec astro build` `node workshop/check-dist.ts`
  - Scope: `src/pages/`, `src/site/`, `src/browser/`, `fixtures/roles.json`, `workshop/check-dist.ts`
  - Known gaps: a link with a filter in its address first paints the unfiltered list and then filters (the page is static); the Last confirmed open time and the Apply addresses in the fixtures are drawn placeholders.
- [x] 6. Subscribe front end: panel, "Check your email" in place, the page the link opens
  - Problem: one small email panel with two doors, behaving as the prototype, with no sending.
  - Done when: `pnpm exec vitest run tests/core/markup.test.ts`
  - Scope: `src/browser/mail-panel.ts`, `src/adapters/subscribe.ts`, `src/core/mail.ts`, `src/pages/joined.astro`
- [x] 7. Walked as a visitor in a browser, pictures kept beside the prototype's
  - Problem: green checks say the parts work, not that the whole is something a person would live in.
  - Done when: `node workshop/check-pictures.ts`
  - Scope: `docs/pictures/`
- [ ] 8. The weekly email and Subscribe, on Cloudflare
  - Problem: Subscribe returns success locally and sends nothing; sending is an act in the owner's name.
  - Waiting on: the owner (Cloudflare account and Workers Paid, a sending address on bci.jobs).
  - What it needs: Cloudflare Email Sending from a Worker (public beta since 2026-04-16; 3,000 a month included on Workers Paid, then $0.35 per 1,000); subscribers in D1; double opt-in as a signed link whose page has a confirm button (a mail scanner opening the link must not confirm); one-click unsubscribe (`List-Unsubscribe` and `List-Unsubscribe-Post` headers plus a page); no address stored before it is confirmed; a rate limit; the weekly digest built from the dataset by program; the "Open the link in the email" door removed from every page when `subscribeMode` becomes `live`. Source: `bci-web/study/research-ship.md` section 4 and `bci-web/study/system/decision-cloudflare.md`.
  - Done when: `pnpm exec vitest run tests/adapters/subscribe.test.ts`
  - Scope: `src/adapters/subscribe.ts`, `worker/`
- [ ] 10. Agent surface: markdown and JSON per role and for the list
  - Problem: agents should read the board without scraping it.
  - Waiting on: the data system's choice of surface (`/.well-known/search`, markdown negotiation, per-role JSON).
  - Today: all open roles as one file, `/roles.json`.
  - Done when: `pnpm exec vitest run tests/agent-surface.test.ts`
  - Scope: `src/pages/`
- [ ] 11. Swap the fixtures for D1 and R2, behind the same door
  - Problem: the fixtures are 60 read rows plus drawn ones; real roles, real apply addresses and real confirmation times come from the collector, which writes them to D1; the site reads the published snapshot from R2.
  - Waiting on: the data model and pipeline from `bci-web/study/system/` (the local tables in `worker/migrations/` are a minimal start, not the model).
  - Done when: `pnpm exec vitest run tests/data-source.test.ts`
  - Scope: `src/data/source.ts`, `src/core/role.ts`, `src/core/parse.ts`, `fixtures/`, `worker/`
- [ ] 12. Deploy to Cloudflare and attach the domain
  - Problem: the domain serves nothing today.
  - Waiting on: the owner (Cloudflare account and Workers Paid; adding bci.jobs to Cloudflare and changing its nameservers at Vercel, where it is registered). `wrangler.jsonc` and the build are ready; production runs `pnpm check` then `pnpm build:production`, which refuses drawn roles.
  - Done when: `node workshop/check-live.ts`
  - Scope: `wrangler.jsonc`, DNS
- [ ] 13. Observability without analytics, on Cloudflare
  - Problem: owners must hear of a failed source, send or deploy before a visitor does, with no cookie and no collector on the page.
  - Waiting on: the owner (Cloudflare account, the address alerts go to); the data system's health record.
  - What it needs: the status page, and a second Cron Trigger that checks the first run's timestamp and emails the owner; no outside account.
  - Done when: `node workshop/check-observability.ts`
  - Scope: `src/pages/status.astro`, `worker/`
- [x] 14. Role page: layout B (strip and side labels) built; real header facts and live check pending
  - Problem: the role page's layout was chosen on board 11 (B, strip and side labels); what its cells hold for a real posting waits on the data system.
  - Decided and built: top bar with only the back link; centred title block (employer in small capitals, role 28 px semibold, place 15 px grey); a strip of Level, Pay and Function with hairlines (a cell whose fact is unknown is left out and the rest share the width; pay only when the posting states one); one Apply centred 24 px under the strip (44 px high, 48 px full width on a phone); 40 px below it the description as rows with the heading in a 150 px side column when the text has headings (760 px column; on a phone headings sit above their text), one plain 680 px block when it has none, nothing when there is no description; "More roles like this" cards; no footnote and no listed or confirmed line; a drawn description carries `drawn: true` and the production build refuses any role with it.
  - Waiting on: the data system's field for pay and level (`pay` is an optional text field here so the strip can be built).
  - Done when: `pnpm exec vitest run tests/core/role-facts.test.ts tests/core/more-roles.test.ts`
  - Scope: `src/site/RoleView.astro`, `src/site/styles/site.css`, `src/core/pages.ts`, `src/core/describe.ts`
- [x] 15. Full text of every posting: blocks, the door, text basis, removal
  - Problem: the owner decided the site shows each employer's full text (bci-web/study/system/decision-full-text.md); that text must never be markup, must be small, and one organisation's text must be removable in one command.
  - Done: `Role.description` is a list of heading, paragraph and list blocks; `toBlocks` in `src/core/html-door.ts` converts an employer's html (links keep their text, images, styles, scripts, comments, hidden elements and every attribute go; 60 KB and 400 blocks at most; zero-width and direction characters removed; a description that is only a link is refused; a body over 6 MB is refused before parsing); each organisation has `textBasis` (none, public or consent; the fixtures are public); `pnpm text:remove -- --org <id>` nulls one organisation's text, sets its basis to none and rebuilds; the role page renders only blocks as escaped text and a check refuses markup injection in it; a role page is held to 5 KB gzipped and the list budgets are unchanged.
  - Done when: `pnpm exec vitest run tests/core/html-door.test.ts tests/core/door.test.ts`
  - Scope: `src/core/html-door.ts`, `src/core/organisation.ts`, `src/core/parse.ts`, `workshop/text-removal.ts`, `workshop/text-remove.ts`
