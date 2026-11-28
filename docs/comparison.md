# The build beside the prototype

Pictures are in `docs/pictures/`, taken in a headless Chrome of its own at 1280 px and 390 px (2x). `mine-*` is this repository's site, `prototype-*` is `bci-web/prototype/bci-jobs.html` as it was on disk at 03:11 on 28 Nov (served with a charset line added, since the file has none). The role page is not compared with the prototype (its role page was rejected and removed); its pictures are in the `mine-role-*` and `mine-phone-role-*` files.

| Part | Same or different | What differs |
| --- | --- | --- |
| Header, title, search | Same | Pixel-identical at 1280 and 390. Inter is served from the site (variable file, latin) instead of Google Fonts. |
| Filters column, options, counts, chips | Same | Identical layout, counts and greyed options. Counts follow the disjunctive rule (an option ignores its own group): `neuralink` plus Intracortical gives 13, ECoG 0, Hardware 8. |
| Results bar, sort, pager, footer | Same | 25 to a page, numbered pages, Previous and Next on a phone, footer after the last row. |
| Email panel, one form two doors | Almost | Panel is 14 px shorter than the prototype's (the prototype's form carries an accidental 14 px bottom margin from a reused class name). Header door says "New roles in the field, every Monday."; list door preselects This search. |
| "Check your email" in place, the page the link opens | Different address | The link opens `/joined/` (a page, no index) instead of `#joined`. The "Open the link in the email" button is kept as the one piece of local chrome and is shown only while `subscribeMode` is `local`. |
| Row to role and back | Different mechanism | The prototype swaps views in one page. Here a row is a link to the role's own page; the slide is a cross-document view transition (12 px, 190 ms, fade; none for keys; reduced motion fades only). Back returns with the search, filters, page, scroll position and highlighted row kept (checked: scroll 700 to 700). The list state travels in the address, not in storage. |
| Role page layout | New (layout B from board 11) | Back-only bar; centred title block; a three-cell strip (Level, Pay, Function; hairlines above, below and between; an unknown fact's cell is left out and the others share the width; pay only when stated); one Apply 220 px wide at least, centred 24 px under the strip (full width on a phone); 40 px below it the description. Where the employer's text has headings: hairline rows with the heading in a 150 px side column and the text beside it, 760 px column; on a phone headings sit above their text. Where it has none: one plain 680 px block. No description: title, strip, Apply, More roles. |
| Apply | Different | One real link that opens the employer's page in a new tab (placeholder addresses on `example.com`), not a toast, with no footnote under it; a closed role has none. |
| Sticky bar | Different | Back link only, stuck to the top while the page scrolls. `Esc` goes back to the list, `a` applies. No position, no previous or next, no `j` and `k` on the role page (decided, not in the prototype's bar). |
| More roles like this | New | Three cards side by side at the foot (employer in small capitals, role up to two lines, place): the three newest open roles sharing the role's modality, filled from its function when fewer than three share it; "All N roles" at the right of the heading. On a phone the cards scroll sideways with the next one peeking. |
| Descriptions | Different | Two roles carry a drawn description, not two in three, with no label on the page: the fixture marks them `drawn: true` and the production build refuses any role that has it. It renders as plain text from an optional field. |
| Closed role | New | No Apply, the date it closed, and the same More roles cards. Page is `noindex` and out of the sitemap. |
| Role page footer | Same | A short page pins the footer to the bottom edge; a long page follows the content. No endorsement paragraph, no report link. |
| Count | Same | 63 open roles; the fixtures hold a 64th, closed, role that is not counted. |

What is new and has no prototype counterpart: one page per role with its own title, description and link image (1200 x 630), `/roles.json` (all open roles, 2,743 bytes gzipped for 63), sitemap with each page's true change time, robots, a 404 page.
