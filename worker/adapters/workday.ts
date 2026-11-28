import workdayFile from "../../data/workday-tenants.json" with { type: "json" };
import { DoorError, asFields, asList, textField } from "../../src/core/door.ts";
import { parseWorkday, tenantName, type Tenant } from "../../src/core/workday.ts";
import { dayOf, listAt, optionalText, parseJson } from "./shared.ts";
import { type Adapter, type Posting } from "./types.ts";

const WORKDAY = parseWorkday(workdayFile);
const PAGE_SIZE = 20;

export function tenantOf(token: string): Tenant {
  const found = WORKDAY.tenants.find((tenant) => tenant.token === token);
  if (found === undefined) {
    throw new DoorError(`tenant ${token}`, "is not in the list of tenants that are read");
  }
  return found;
}

export function tenantOrigin(token: string): string {
  return tenantOf(token).origin;
}

function apiBase(tenant: Tenant): string {
  return `${tenant.origin}/wday/cxs/${tenantName(tenant)}/${tenant.site}`;
}

export const workday: Adapter = {
  vendor: "workday",
  detailRequired: true,
  maxDetails: 20,
  listUrl: (token) => `${apiBase(tenantOf(token))}/jobs`,
  listBodies: () => WORKDAY.terms.map((term) => JSON.stringify({ appliedFacets: {}, limit: PAGE_SIZE, offset: 0, searchText: term })),
  parseList(body, token) {
    const tenant = tenantOf(token);
    return listAt(parseJson(body, "workday list"), "jobPostings", "workday list").map((job, index): Posting => {
      const where = `workday list.jobPostings[${index}]`;
      const path = textField(job, "externalPath", where);
      const bullets = job["bulletFields"] === undefined ? [] : asList(job["bulletFields"], `${where}.bulletFields`);
      const first = bullets[0];
      const sourceId = typeof first === "string" && first !== "" ? first : (path.split("_").at(-1) ?? "");
      return {
        sourceId,
        title: textField(job, "title", where),
        place: optionalText(job, "locationsText", where) ?? "",
        remote: false,
        postedOn: null,
        employer: null,
        deadline: null,
        changeStamp: "-",
        applyUrl: `${tenant.origin}/${tenant.site}${path}`,
        descriptionHtml: null,
        pay: null,
      };
    });
  },
  detailUrl(token, posting) {
    const tenant = tenantOf(token);
    const prefix = `${tenant.origin}/${tenant.site}`;
    return posting.applyUrl.startsWith(prefix) ? `${apiBase(tenant)}${posting.applyUrl.slice(prefix.length)}` : null;
  },
  parseDetail(body) {
    const info = asFields(asFields(parseJson(body, "workday detail"), "workday detail")["jobPostingInfo"], "workday detail.jobPostingInfo");
    return {
      title: optionalText(info, "title", "workday detail"),
      descriptionHtml: optionalText(info, "jobDescription", "workday detail"),
      postedOn: dayOf(info["startDate"]),
      pay: null,
      place: optionalText(info, "location", "workday detail"),
      employer: null,
      deadline: dayOf(info["endDate"]),
    };
  },
};
