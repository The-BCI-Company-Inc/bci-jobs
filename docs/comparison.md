# The build beside the prototype

Pictures are in `docs/pictures/`, taken in a headless Chrome of its own at 1280 px and 390 px (2x). `mine-*` is this repository's site, `prototype-*` is `bci-web/prototype/bci-jobs.html` as it was on disk at 03:11 on 28 Nov (served with a charset line added, since the file has none). The prototype's role page in that file differs from the one the brief describes (see the first row).

| Part | Same or different | What differs |
| --- | --- | --- |
| Header, title, search | Same | Pixel-identical at 1280 and 390. Inter is served from the site (variable file, latin) instead of Google Fonts. |
| Filters column, options, counts, chips | Same | Identical layout, counts and greyed options. Counts follow the disjunctive rule (an option ignores its own group): `neuralink` plus Intracortical gives 13, ECoG 0, Hardware 8. |
| Results bar, sort, pager, footer | Same | 25 to a page, numbered pages, Previous and Next on a phone, footer after the last row. |
| Email panel, one form two doors | Almost | Panel is 14 px shorter than the prototype's (the prototype's form carries an accidental 14 px bottom margin from a reused class name). Header door says "New roles in the field, every Monday."; list door preselects This search. |
| "Check your email" in place, the page the link opens | Different address | The link opens `/joined/` (a page, no index) instead of `#joined`. The "Open the link in the email" button is kept as the one piece of local chrome and is shown only while `subscribeMode` is `local`. |
| Row to role and back | Different mechanism | The prototype swaps views in one page. Here a row is a link to the role's own page; the slide is a cross-document view transition (12 px, 190 ms, fade; none for keys; reduced motion fades only). Back returns with the search, filters, page, scroll position and highlighted row kept (checked: scroll 700 to 700). The list state travels in the address, not in storage. |
| Role page, facts and Apply | Different from the current prototype file | Built to the brief and board 11: centred title, facts table (function, level, modality, listed, last confirmed open, found at), full-width Apply, description, Apply again. The current prototype file has a left-aligned title, inline facts and one Apply beside a note; the file I read first had the table. |
| Apply | Different | A real link that opens the employer's page in a new tab (placeholder addresses on example.com in the fixtures) instead of a toast. |
| Last confirmed open | Different | "Nov 28, 6:02 am UTC", written as a date, because a static page cannot say "today". The time is drawn. |
| Role position and stepping | Same, from the address | "3 of 13", previous and next, `j` and `k`, `Esc` back to the list, `a` to apply. Opened directly, with no list in the address, it steps through all 63. |
| Descriptions | Different | Two roles carry a drawn description (one long, one short), not two in three. It renders as plain text from an optional field. |
| Closed role | New | No Apply, the date it closed, no stepping, and the three newest open roles in the same function. Page is `noindex` and out of the sitemap. |
| Role page footer | Same | A short page pins the footer to the bottom edge; a long page follows the content. No endorsement paragraph, no report link. |
| Small defect in the prototype | Fixed here | The prototype's second Apply note is underlined because its class name `again` collides with the "Use another address" link style. |
| Count | Same | 63 open roles; the fixtures hold a 64th, closed, role that is not counted. |

What is new and has no prototype counterpart: one page per role with its own title, description and link image (1200 x 630), `/roles.json` (all open roles, 2,743 bytes gzipped for 63), sitemap with each page's true change time, robots, a 404 page.
