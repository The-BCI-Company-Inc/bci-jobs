import { asFields, textField } from "../../src/core/door.ts";
import { joinPlace, listAt, optionalText, parseJson, sourceIdOf } from "./shared.ts";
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
        changeStamp: null,
        applyUrl: `${vendorOrigin("bamboohr", token)}/careers/${id}`,
        descriptionHtml: null,
        pay: null,
      };
    });
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
