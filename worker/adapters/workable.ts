import { textField } from "../../src/core/door.ts";
import { dayOf, joinPlace, listAt, optionalText, parseJson } from "./shared.ts";
import { type Adapter } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

export const workable: Adapter = {
  vendor: "workable",
  listUrl: (token) => `${vendorOrigin("workable", token)}/api/v1/widget/accounts/${token}`,
  parseList(body) {
    return listAt(parseJson(body, "workable list"), "jobs", "workable list").map((job, index) => {
      const where = `workable list.jobs[${index}]`;
      return {
        sourceId: optionalText(job, "shortcode", where) ?? textField(job, "id", where),
        title: textField(job, "title", where),
        place: joinPlace([optionalText(job, "city", where), optionalText(job, "state", where), optionalText(job, "country", where)]),
        remote: job["telecommuting"] === true,
        postedOn: dayOf(job["published_on"] ?? job["created_at"]),
        employer: null,
        deadline: null,
        changeStamp: null,
        applyUrl: optionalText(job, "url", where) ?? textField(job, "shortlink", where),
        descriptionHtml: null,
        pay: null,
      };
    });
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
