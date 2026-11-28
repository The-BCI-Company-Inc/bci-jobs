export const LIVE_P95_SECONDS = 900;
export const MIN_TRIALS_FOR_P95 = 20;

export const BEACON_HOST = "static.cloudflareinsights.com";

export interface PageHeaders {
  readonly path: string;
  readonly cacheControl: string | null;
  readonly contentSecurityPolicy: string | null;
  readonly hasBeacon: boolean;
}

export interface LiveObservation {
  readonly origin: string;
  readonly snapshotStatus: number;
  readonly snapshotKey: string | null;
  readonly builtKey: string | null;
  readonly openInSnapshot: number;
  readonly openInList: number | null;
  readonly samplePageGzipBytes: number | null;
  readonly samplePageStatus: number | null;
  readonly closedPageStatus: number | null;
  readonly answers: readonly { readonly path: string; readonly status: number; readonly expected: number }[];
  readonly pages: readonly PageHeaders[];
  readonly outbound: { readonly status: number; readonly location: string | null } | null;
  readonly www: { readonly status: number; readonly location: string | null } | null;
  readonly sitemapLocations: number;
  readonly budgetBytes: number;
  readonly liveSeconds: readonly number[];
}

export function p95(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? null;
}

export function liveFindings(seen: LiveObservation): string[] {
  const found: string[] = [];
  if (seen.snapshotStatus !== 200) {
    found.push(`${seen.origin}/snapshot.json answered ${seen.snapshotStatus}: nothing is published.`);
    return found;
  }
  if (seen.builtKey !== seen.snapshotKey) {
    found.push(`The site was built from ${seen.builtKey ?? "no snapshot"} but ${seen.snapshotKey ?? "nothing"} is published: the live list is behind.`);
  }
  if (seen.openInList !== seen.openInSnapshot) {
    found.push(`The live list holds ${seen.openInList ?? "no"} open roles but the published snapshot holds ${seen.openInSnapshot}.`);
  }
  if (seen.openInSnapshot > 0 && seen.samplePageStatus !== 200) {
    found.push(`A role page answered ${seen.samplePageStatus ?? "nothing"}, not 200.`);
  }
  if (seen.samplePageGzipBytes !== null && seen.samplePageGzipBytes > seen.budgetBytes) {
    found.push(`A role page is ${seen.samplePageGzipBytes} bytes gzipped, over the ${seen.budgetBytes} budget.`);
  }
  if (seen.closedPageStatus !== null && seen.closedPageStatus !== 410) {
    found.push(`A closed role answered ${seen.closedPageStatus}, not 410.`);
  }
  for (const answer of seen.answers) {
    if (answer.status !== answer.expected) {
      found.push(`${seen.origin}${answer.path} answered ${answer.status} to a browser, not ${answer.expected}.`);
    }
  }
  for (const page of seen.pages) {
    if (page.cacheControl?.includes("no-transform") === true) {
      found.push(`${seen.origin}${page.path} says Cache-Control: no-transform, so Cloudflare may not add its Web Analytics beacon.`);
    }
    if (page.contentSecurityPolicy !== null && !page.contentSecurityPolicy.includes(BEACON_HOST)) {
      found.push(`${seen.origin}${page.path} sets a content policy that does not allow ${BEACON_HOST}, so the Web Analytics beacon is blocked.`);
    }
    if (!page.hasBeacon) {
      found.push(`${seen.origin}${page.path} carries no Web Analytics beacon (${BEACON_HOST}).`);
    }
  }
  if (seen.outbound !== null && (seen.outbound.status !== 302 || !(seen.outbound.location ?? "").includes("utm_source=bci.jobs"))) {
    found.push(`An Apply address answered ${seen.outbound.status} with ${seen.outbound.location ?? "no address"}, not a 302 to the employer with utm_source=bci.jobs.`);
  }
  if (seen.www !== null && (seen.www.status !== 301 || seen.www.location !== `${seen.origin}/`)) {
    found.push(`www answered ${seen.www.status} with ${seen.www.location ?? "no address"}, not a 301 to ${seen.origin}/.`);
  }
  if (seen.sitemapLocations < seen.openInSnapshot) {
    found.push(`The sitemap lists ${seen.sitemapLocations} addresses, fewer than the ${seen.openInSnapshot} open roles.`);
  }
  const spread = p95(seen.liveSeconds);
  if (seen.liveSeconds.length >= MIN_TRIALS_FOR_P95 && spread !== null && spread > LIVE_P95_SECONDS) {
    found.push(`A changed posting takes ${Math.round(spread)} s (95th percentile over ${seen.liveSeconds.length} publishes) to reach the live site; the promise is ${LIVE_P95_SECONDS} s.`);
  }
  return found;
}
