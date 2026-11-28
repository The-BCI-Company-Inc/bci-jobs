import { type Vendor } from "../../src/core/catalogue.ts";

const ORIGINS: Readonly<Record<Vendor, (token: string) => string>> = {
  greenhouse: () => "https://boards-api.greenhouse.io",
  lever: () => "https://api.lever.co",
  personio: (token) => `https://${token}.jobs.personio.de`,
  bamboohr: (token) => `https://${token}.bamboohr.com`,
  workable: () => "https://apply.workable.com",
  breezy: (token) => `https://${token}.breezy.hr`,
  smartrecruiters: () => "https://api.smartrecruiters.com",
  ashby: () => "https://api.ashbyhq.com",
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
};

export function vendorOrigin(vendor: Vendor, token: string): string {
  return ORIGINS[vendor](token);
}

export function vendorApplyDomains(vendor: Vendor): readonly string[] {
  return APPLY_DOMAINS[vendor];
}
