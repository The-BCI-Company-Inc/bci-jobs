# Parts

Generated from parts.json by `pnpm generate`. Do not edit by hand: change parts.json and run `pnpm generate`.

| Part | Path | Holds | May use |
| --- | --- | --- | --- |
| core | `src/core` | The meaning of a role and everything computed from roles: the typed record, the parser at the door, filtering and counting, formatting, addresses. Pure: no page, no file, no network, no clock of its own. | - |
| data | `src/data` | Where roles come from and the other reaches into the machine (files, environment). Today the source is a fixtures file; the data system replaces this one seam. | core |
| adapters | `src/adapters` | Acts that leave the page, each behind one function a platform plugs in. Today: subscribing to the weekly email, which succeeds locally and sends nothing. | core |
| browser | `src/browser` | The code that runs in the visitor's page: the list with its filters, the role page's neighbours, the email panel. Reads roles once through one loader and keeps state in the address. | core, adapters |
| site | `src/site` | How a page looks: layouts, components, styles, fonts and the link-image drawing. | core, browser |
| pages | `src/pages` | The addresses of the site, one file each. Thin: each fetches roles from the data seam and hands them to a layout. | core, data, site, browser |
| worker | `worker` | What runs on Cloudflare's side, with no page: the cron collector's skeleton, the local database schema (roles, events, the published snapshot pointer) and the typed reads and writes over it. Platform-free except its entry file, which gets Cloudflare's types. | core |
| config | `.` | The build and test tool settings at the root of the repository. | core |
| workshop | `workshop` | The checks, generators and scripts that build and judge the repository. Never shipped. | core, data, adapters, browser, site, pages, config, worker |
| tests | `tests` | Tests that run a thing and read what comes out. Each new test is proved by breaking what it guards. | core, data, adapters, browser, site, pages, config, workshop, worker |
