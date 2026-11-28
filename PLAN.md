# bci.jobs build plan

The whole-field brain-computer-interface jobs board and open dataset, maintained by BCI.INC. This page is the build checklist. `pnpm plan` runs each step's "Done when" commands and prints the step done or open; it also ticks the boxes below, so a box is ticked only when a program says so. A step is finished only when it is live and was seen working there: landing its code is not enough.

Product spec and the owner's words: `bci-web/SPEC.md` in the BCI studio. Design: canvas boards 7 to 11 and the prototype `bci-web/prototype/bci-jobs.html`. The data pipeline and the data model are designed apart (`bci-web/study/system/`); this repository only reads roles through one seam, `src/data/source.ts`.

Each step: the problem, what makes it done (commands in backticks), and the paths it touches.

- [x] 1. Language, strictest settings, one command, three wires
  - Problem: agents copy the nearest example, so the first files must be right and every later file checked.
  - Done when: `pnpm check:static`
  - Scope: `tsconfig.json`, `src/core/tsconfig.json`, `eslint.config.mjs`, `workshop/`, `.githooks/`, `.github/workflows/`, `.claude/`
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
- [ ] 5. Static site from fixtures: list, role pages, link images, sitemap, robots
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
- [ ] 8. The real subscribe adapter
  - Problem: Subscribe returns success locally and sends nothing; sending is an act in the owner's name.
  - Waiting on: the owner (Resend account, DNS approval for the sending domain, a postal address for the email footer).
  - What it needs: Resend audience and sending from `weekly@bci.jobs`; double opt-in as a signed link whose page has a confirm button (a mail scanner opening the link must not confirm); one-click unsubscribe (`List-Unsubscribe` and `List-Unsubscribe-Post` headers plus a page); no address stored before it is confirmed; a rate limit; the weekly digest built from the dataset by program; the "Open the link in the email" door removed from every page when `subscribeMode` becomes `live`. Source: `bci-web/study/research-ship.md` section 4.
  - Done when: `pnpm exec vitest run tests/adapters/subscribe.test.ts`
  - Scope: `src/adapters/subscribe.ts`, `api/`
- [ ] 9. Job markup on a role page that has a full description
  - Problem: Google requires the full description on the page and forbids the markup elsewhere; fabricated markup on drawn roles would be false.
  - Waiting on: the description posture (full text, excerpt or fields), decided by the owner after the rights hour and the data system.
  - Today: the page renders an optional description as sanitized text and the built-site check refuses `JobPosting` on any page without one.
  - Done when: `pnpm exec vitest run tests/job-posting.test.ts`
  - Scope: `src/site/RoleView.astro`, `src/core/pages.ts`
- [ ] 10. Agent surface: markdown and JSON per role and for the list
  - Problem: agents should read the board without scraping it.
  - Waiting on: the data system's choice of surface (`/.well-known/search`, markdown negotiation, per-role JSON).
  - Today: all open roles as one file, `/roles.json`.
  - Done when: `pnpm exec vitest run tests/agent-surface.test.ts`
  - Scope: `src/pages/`
- [ ] 11. Swap the fixtures for the data system's source
  - Problem: the fixtures are 60 read rows plus drawn ones; real roles, real apply addresses and real confirmation times come from the collector.
  - Waiting on: the data model and pipeline from `bci-web/study/system/`.
  - Done when: `pnpm exec vitest run tests/data-source.test.ts`
  - Scope: `src/data/source.ts`, `src/core/role.ts`, `src/core/parse.ts`, `fixtures/`
- [ ] 12. Deploy to Vercel and attach the domain
  - Problem: the domain serves nothing today.
  - Waiting on: the owner (Vercel project, domain attach, repository remote); the workflow file and the build are ready.
  - Done when: `node workshop/check-live.ts`
  - Scope: `vercel.json`, DNS
- [ ] 13. Observability without analytics
  - Problem: owners must hear of a failed source, send or deploy before a visitor does, with no cookie and no collector on the page.
  - Waiting on: the data system's health record, a dead-man's switch account, and the owner's choice of channel.
  - Done when: `node workshop/check-observability.ts`
  - Scope: `src/pages/status.astro`, `workshop/`
- [x] 14. Role page: layout B (strip and side labels) built; real header facts and live check pending
  - Problem: the role page's layout was chosen on board 11 (B, strip and side labels); what its cells hold for a real posting waits on the data system.
  - Decided and built: top bar with only the back link; centred title block (employer in small capitals, role 28 px semibold, place 15 px grey); a strip of Level, Pay and Function with hairlines (a cell whose fact is unknown is left out and the rest share the width; pay only when the posting states one); one Apply centred 24 px under the strip (44 px high, 48 px full width on a phone); 40 px below it the description as rows with the heading in a 150 px side column when the text has headings (760 px column; on a phone headings sit above their text), one plain 680 px block when it has none, nothing when there is no description; "More roles like this" cards; no footnote and no listed or confirmed line; a drawn description carries `drawn: true` and the production build refuses any role with it.
  - Waiting on: the data system's field for pay and level (`pay` is an optional text field here so the strip can be built); the description posture (PLAN step 9).
  - Done when: `pnpm exec vitest run tests/core/role-facts.test.ts tests/core/more-roles.test.ts`
  - Scope: `src/site/RoleView.astro`, `src/site/styles/site.css`, `src/core/pages.ts`, `src/core/describe.ts`
