import { asFields } from "../../src/core/door.ts";
import { dayOf, listAt, optionalText, parseJson, sourceIdOf } from "./shared.ts";
import { type Adapter } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";
import { textField } from "../../src/core/door.ts";

export const greenhouse: Adapter = {
  vendor: "greenhouse",
  listUrl: (token) => `${vendorOrigin("greenhouse", token)}/v1/boards/${token}/jobs`,
  parseList(body) {
    return listAt(parseJson(body, "greenhouse list"), "jobs", "greenhouse list").map((job, index) => {
      const where = `greenhouse list.jobs[${index}]`;
      const location = job["location"] === undefined || job["location"] === null ? null : asFields(job["location"], `${where}.location`);
      return {
        sourceId: sourceIdOf(job, "id", where),
        title: textField(job, "title", where),
        place: location === null ? "" : (optionalText(location, "name", `${where}.location`) ?? ""),
        remote: false,
        postedOn: dayOf(job["first_published"]),
        employer: null,
        deadline: null,
        changeStamp: optionalText(job, "updated_at", where),
        applyUrl: textField(job, "absolute_url", where),
        descriptionHtml: null,
        pay: null,
      };
    });
  },
  detailUrl: (token, posting) => `${vendorOrigin("greenhouse", token)}/v1/boards/${token}/jobs/${posting.sourceId}`,
  parseDetail(body) {
    const content = optionalText(asFields(parseJson(body, "greenhouse detail"), "greenhouse detail"), "content", "greenhouse detail");
    return content === null ? null : { descriptionHtml: content, postedOn: null, pay: null };
  },
};
