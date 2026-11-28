import { DoorError, asFields, asList, textField } from "./door.ts";

export interface Tenant {
  readonly token: string;
  readonly origin: string;
  readonly site: string;
}

export interface WorkdayFile {
  readonly terms: readonly string[];
  readonly tenants: readonly Tenant[];
}

export function tenantName(tenant: Tenant): string {
  return /^https:\/\/([a-z0-9-]+)\./.exec(tenant.origin)?.[1] ?? tenant.origin;
}

export function parseWorkday(raw: unknown): WorkdayFile {
  const file = asFields(raw, "workday file");
  const terms = asList(file["terms"], "workday file.terms").map((term, index) => {
    if (typeof term !== "string" || term.trim() === "") {
      throw new DoorError(`terms[${index}]`, "expected a search term");
    }
    return term;
  });
  const tenants = asList(file["tenants"], "workday file.tenants").map((entry, index): Tenant => {
    const where = `tenants[${index}]`;
    const fields = asFields(entry, where);
    const origin = textField(fields, "origin", where);
    if (!/^https:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com$/.test(origin)) {
      throw new DoorError(`${where}.origin`, "expected a Workday origin like https://name.wd5.myworkdayjobs.com");
    }
    const site = textField(fields, "site", where);
    if (!/^[A-Za-z0-9_-]+$/.test(site)) {
      throw new DoorError(`${where}.site`, "expected the site name, letters, digits, - and _ only");
    }
    return { token: textField(fields, "token", where), origin, site };
  });
  const seen = new Set<string>();
  for (const tenant of tenants) {
    if (seen.has(tenant.token)) {
      throw new DoorError(`tenant ${tenant.token}`, "appears twice");
    }
    seen.add(tenant.token);
  }
  return { terms, tenants };
}
