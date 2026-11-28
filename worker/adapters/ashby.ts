import { asFields, textField } from "../../src/core/door.ts";
import { dayOf, listAt, optionalText, parseJson, sourceIdOf } from "./shared.ts";
import { type Adapter } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

export const ashby: Adapter = {
  vendor: "ashby",
  listUrl: (token) => `${vendorOrigin("ashby", token)}/posting-api/job-board/${token}?includeCompensation=true`,
  parseList(body) {
    const postings = [];
    for (const [index, job] of listAt(parseJson(body, "ashby list"), "jobs", "ashby list").entries()) {
      const where = `ashby list.jobs[${index}]`;
      if (job["isListed"] === false) {
        continue;
      }
      const compensation = job["compensation"] === undefined || job["compensation"] === null ? null : asFields(job["compensation"], `${where}.compensation`);
      postings.push({
        sourceId: sourceIdOf(job, "id", where),
        title: textField(job, "title", where),
        place: optionalText(job, "location", where) ?? "",
        remote: job["isRemote"] === true,
        postedOn: dayOf(job["publishedAt"]),
        employer: null,
        deadline: null,
        changeStamp: null,
        applyUrl: optionalText(job, "applyUrl", where) ?? textField(job, "jobUrl", where),
        descriptionHtml: optionalText(job, "descriptionHtml", where),
        pay: compensation === null ? null : optionalText(compensation, "compensationTierSummary", `${where}.compensation`),
      });
    }
    return postings;
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
