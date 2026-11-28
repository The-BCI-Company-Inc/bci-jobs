import { asFields, textField } from "../../src/core/door.ts";
import { dayOf, joinPlace, listAt, optionalText, parseJson, sourceIdOf } from "./shared.ts";
import { type Adapter } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

export const bamboohr: Adapter = {
  vendor: "bamboohr",
  listUrl: (token) => `${vendorOrigin("bamboohr", token)}/careers/list`,
  parseList(body, token) {
    return listAt(parseJson(body, "bamboohr list"), "result", "bamboohr list").map((job, index) => {
      const where = `bamboohr list.result[${index}]`;
      const location = job["location"] === undefined || job["location"] === null ? {} : asFields(job["location"], `${where}.location`);
      const id = sourceIdOf(job, "id", where);
      return {
        sourceId: id,
        title: textField(job, "jobOpeningName", where),
        place: joinPlace([optionalText(location, "city", `${where}.location`), optionalText(location, "state", `${where}.location`)]),
        remote: job["isRemote"] === true || job["locationType"] === "1",
        postedOn: null,
        employer: null,
        deadline: null,
        changeStamp: [job["jobOpeningName"], job["departmentLabel"], job["employmentStatusLabel"], job["locationType"], location["city"], location["state"]].map((part) => (typeof part === "string" ? part : "")).join("|"),
        applyUrl: `${vendorOrigin("bamboohr", token)}/careers/${id}`,
        descriptionHtml: null,
        pay: null,
      };
    });
  },
  detailUrl: (token, posting) => `${vendorOrigin("bamboohr", token)}/careers/${posting.sourceId}/detail`,
  parseDetail(body) {
    const result = asFields(asFields(parseJson(body, "bamboohr detail"), "bamboohr detail")["result"], "bamboohr detail.result");
    const opening = asFields(result["jobOpening"], "bamboohr detail.result.jobOpening");
    const description = optionalText(opening, "description", "bamboohr detail.result.jobOpening");
    return description === null ? null : { descriptionHtml: description, postedOn: dayOf(opening["datePosted"]), pay: optionalText(opening, "compensation", "bamboohr detail.result.jobOpening") };
  },
};
