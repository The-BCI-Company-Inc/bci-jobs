import { DoorError } from "../../src/core/door.ts";
import { type Vendor } from "../../src/core/catalogue.ts";
import { boardOrigin } from "./jsonld.ts";
import { tenantOrigin } from "./workday.ts";

export const CAMPUS_HOSTS: Readonly<Record<string, string>> = {
  ucsf: "aprecruit.ucsf.edu",
  ucdavis: "recruit.ucdavis.edu",
  berkeley: "aprecruit.berkeley.edu",
  ucsd: "apol-recruit.ucsd.edu",
  ucla: "recruit.apo.ucla.edu",
  uci: "recruit.ap.uci.edu",
  ucsb: "recruit.ap.ucsb.edu",
  ucr: "aprecruit.ucr.edu",
  ucmerced: "recruit.ucmerced.edu",
  ucsc: "apo-recruit.ucsc.edu",
};

function campusHost(token: string): string {
  const host = CAMPUS_HOSTS[token];
  if (host === undefined) {
    throw new DoorError(`campus ${token}`, "is not one of the campuses that are read");
  }
  return host;
}

const ORIGINS: Readonly<Record<Vendor, (token: string) => string>> = {
  greenhouse: () => "https://boards-api.greenhouse.io",
  lever: () => "https://api.lever.co",
  personio: (token) => `https://${token}.jobs.personio.de`,
  bamboohr: (token) => `https://${token}.bamboohr.com`,
  workable: () => "https://apply.workable.com",
  breezy: (token) => `https://${token}.breezy.hr`,
  smartrecruiters: () => "https://api.smartrecruiters.com",
  ashby: () => "https://api.ashbyhq.com",
  jobbank: () => "https://bcisociety.org",
  ucrecruit: (token) => `https://${campusHost(token)}`,
  jsonld: (token) => boardOrigin(token),
  workday: (token) => tenantOrigin(token),
};

const APPLY_DOMAINS: Readonly<Record<Vendor, readonly string[]>> = {
  greenhouse: ["greenhouse.io"],
  lever: ["lever.co"],
  personio: ["personio.de", "personio.com"],
  bamboohr: ["bamboohr.com"],
  workable: ["workable.com"],
  breezy: ["breezy.hr"],
  smartrecruiters: ["smartrecruiters.com"],
  ashby: ["ashbyhq.com"],
  jobbank: ["bcisociety.org"],
  ucrecruit: Object.values(CAMPUS_HOSTS),
  jsonld: [],
  workday: [],
};

export function vendorOrigin(vendor: Vendor, token: string): string {
  return ORIGINS[vendor](token);
}

export function vendorApplyDomains(vendor: Vendor): readonly string[] {
  return APPLY_DOMAINS[vendor];
}
