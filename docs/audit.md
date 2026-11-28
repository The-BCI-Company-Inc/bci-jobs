# The academic audit

A list built from our own channels flatters them. The audit asks the question from outside: given a set of openings someone else found, how many does bci.jobs list, how soon after they were first public, and how many exist that neither side holds.

## Run it

```
node workshop/audit-academic.ts --fixture                     the first capture against itself (must say 100% and 0 days)
node workshop/audit-academic.ts --fixture --listing empty     against nothing (must say 0%)
node workshop/audit-academic.ts --fixture --listing live      the first capture against what bci.jobs lists today
node workshop/audit-academic.ts --capture <file> --listing live    a later capture against today's listing
```

`--json` prints the same numbers for a program. A capture is a list of `{id, kind, title, institution, lab, strict, firstPublic, channel}` (the file `fixtures/academic/audit-gold.json` is the first one: the study's 83 openings, 51 strict, 64 with the day they were first public). A listing is the open academic roles in `/snapshot.json`, each with the day we first found it.

## What the numbers mean

- **Recall**: openings of the capture that bci.jobs lists, over the capture. An opening is "the same" when the institution agrees and either the lab's principal investigator (the name, or the name in brackets after the lab's) is in the listing's title or lab, or at least two title words and 40% of them are shared. Each listed role answers at most one captured opening, and one that is the same title is preferred. Strict recall counts only openings that name a brain interface in their own words.
- **Lead**: days from the day the opening was first public to the day we first found it (median, over the openings that have both days). It is not the days to when the role was posted on its board: a role found late has a long lead however old its board entry is.
- **Estimate of what exists** (Chapman's form of capture-recapture, with its 95% range): from the capture's size, the listing's size and how many are in both. It assumes the two sets are found independently of each other. The first capture is not independent of us (its web search and our scheduled search will be the same kind of search), so until the monthly capture is made a different way the estimate is shown and not relied on.

## The monthly capture

Once a month someone who has not read bci.jobs captures the openings of the last month a different way (a query set on a web search, the two mailing lists, the Society's Job Bank), writes them in the capture's form with the first public day, and runs the audit with `--capture`. The file is kept beside the first one in `fixtures/academic/`, named with the month. The targets, from the study: about 5% of the estimated population by feeds, lists and boards alone and about 25% once the scheduled search runs; 12% of strict by feeds and lists alone; a median lead of 3 days or less for what feeds carry.

## First measurement (2026-11-28, `--fixture --listing live`)

| | |
|---|---|
| openings in the capture | 83 (51 strict) |
| open academic roles listed | 13 |
| recall | 9 of 83 (11%) |
| strict recall | 7 of 51 (14%) |
| median lead | 37.5 days over 4 dated openings |
| estimate of what exists | about 117 (87 to 151), not relied on |

The 83 are what four captures of the whole web found; what we list today comes from the Job Bank, boards, 14 watched lab pages and lists, with Workday sources, the lab door and scheduled search not yet returning anything. The recall is the starting number, not a target met. The lead is long because most of what we list we found only this month, after the opening was first public.
