# The build beside the prototype

Pictures are in `docs/pictures/`, taken in a headless Chrome of its own at 1280 px and 390 px (2x). `mine-*` is this repository's site, `prototype-*` is `bci-web/prototype/bci-jobs.html` as it was on disk at 03:11 on 28 Nov (served with a charset line added, since the file has none). The role page is not compared: its layout was rejected and is being redrawn (PLAN.md step 14), so the prototype's role pictures were removed.

| Part | Same or different | What differs |
| --- | --- | --- |
| Header, title, search | Same | Pixel-identical at 1280 and 390. Inter is served from the site (variable file, latin) instead of Google Fonts. |
| Filters column, options, counts, chips | Same | Identical layout, counts and greyed options. Counts follow the disjunctive rule (an option ignores its own group): `neuralink` plus Intracortical gives 13, ECoG 0, Hardware 8. |
| Results bar, sort, pager, footer | Same | 25 to a page, numbered pages, Previous and Next on a phone, footer after the last row. |
| Email panel, one form two doors | Almost | Panel is 14 px shorter than the prototype's (the prototype's form carries an accidental 14 px bottom margin from a reused class name). Header door says "New roles in the field, every Monday."; list door preselects This search. |
| "Check your email" in place, the page the link opens | Different address | The link opens `/joined/` (a page, no index) instead of `#joined`. The "Open the link in the email" button is kept as the one piece of local chrome and is shown only while `subscribeMode` is `local`. |
| Row to role and back | Different mechanism | The prototype swaps views in one page. Here a row is a link to the role's own page; the slide is a cross-document view transition (12 px, 190 ms, fade; none for keys; reduced motion fades only). Back returns with the search, filters, page, scroll position and highlighted row kept (checked: scroll 700 to 700). The list state travels in the address, not in storage. |
| Role page layout | Pending | Built only as the lead asked: a centred title block (employer in small capitals, role 28 px semibold, place 15 px grey), one Apply with its note, then the description as plain text in the 680 px column. No facts table, no listed or confirmed lines: pending the decided layout (PLAN.md step 14). |
| Apply | Different | One real link that opens the employer's page in a new tab (placeholder addresses on `example.com`), not a toast; a closed role has none. |
| Sticky bar: back, position, previous and next | Same, from the address | "3 of 13", previous and next, `j` and `k`, `Esc` back to the list, `a` to apply, and the bar stays at the top while the page scrolls. Opened directly, with no list in the address, it steps through all 63. |
| Descriptions | Different | Two roles carry a drawn description (one long, one short), not two in three, labelled as drawn. It renders as plain text from an optional field. |
| Closed role | New | No Apply, the date it closed, no stepping, and the three newest open roles in the same function. Page is `noindex` and out of the sitemap. |
| Role page footer | Same | A short page pins the footer to the bottom edge; a long page follows the content. No endorsement paragraph, no report link. |
| Count | Same | 63 open roles; the fixtures hold a 64th, closed, role that is not counted. |

What is new and has no prototype counterpart: one page per role with its own title, description and link image (1200 x 630), `/roles.json` (all open roles, 2,743 bytes gzipped for 63), sitemap with each page's true change time, robots, a 404 page.
