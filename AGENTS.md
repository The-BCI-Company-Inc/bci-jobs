# bci.jobs

The whole-field brain-computer-interface jobs board and open dataset, "Maintained by BCI.INC". A static Astro site: the list, one page per role, a link image per address, a sitemap, and one JSON file of all open roles that the browser loads once and filters itself.

Where things are: `PARTS.md` (what each folder holds and may import, generated from `parts.json`), `PLAN.md` (the build checklist; `pnpm plan` prints its state). Commands: `pnpm check` runs everything (it is also the commit hook, the edit hook and the CI job), `pnpm dev` serves the site, `pnpm generate` rewrites generated files.

## What no check holds yet

Each line here is a gap. When a check can hold it, write the check and delete the line.

- The look is light only: white page, near-black text, Inter, one centred column (list page up to 968 px, role page 680 px). No dark mode and no theme switch. The interface checker from the interface-craft skill is not wired in.
- Header is only the wordmark and a Subscribe button. Footer is "Maintained by BCI.INC" (BCI.INC linked), centred, 12 px grey, no rule, and pinned to the window's bottom edge on a short page. The role page has no endorsement paragraph and no "Report a problem".
- A role's description is an optional field and renders as plain text through `src/core/describe.ts`. Never put an employer's words through `set:html`.
- Roles reach the site only through `src/data/source.ts`. The data system replaces that one module; do not design the data model here.
- Sending is an act in the owner's name. `src/adapters/subscribe.ts` returns success locally and sends nothing. Do not add a send call, a stored address or a third-party request.
- Every visible change is looked at in a browser of your own at 1280 px and 390 px, beside the prototype, before it is handed back. Green checks say the parts work, not that the whole is right.
- The role page is layout B from board 11: back-only bar, title block, a Level, Pay and Function strip, one Apply, description rows. Do not add a footnote, listed or confirmed lines, a second Apply or a small Apply in the bar, and do not bring back position or previous and next. `pay` is an optional field added only so the strip exists; the data system owns the real model.
- A fixture's drawn text is marked `drawn: true` and never labelled on the page; the production build (`VERCEL_ENV=production`) refuses any role that carries it. Keep real descriptions out of the fixtures.
