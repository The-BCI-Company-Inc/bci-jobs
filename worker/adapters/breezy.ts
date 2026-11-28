import { asFields, textField } from "../../src/core/door.ts";
import { dayOf, listAt, optionalText, parseJson, sourceIdOf } from "./shared.ts";
import { type Adapter } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

export const breezy: Adapter = {
  vendor: "breezy",
  listUrl: (token) => `${vendorOrigin("breezy", token)}/json`,
  parseList(body) {
    return listAt(parseJson(body, "breezy list"), null, "breezy list").map((job, index) => {
      const where = `breezy list[${index}]`;
      const location = job["location"] === undefined || job["location"] === null ? {} : asFields(job["location"], `${where}.location`);
      return {
        sourceId: sourceIdOf(job, "id", where),
        title: textField(job, "name", where),
        place: optionalText(location, "name", `${where}.location`) ?? "",
        remote: location["is_remote"] === true,
        postedOn: dayOf(job["published_date"]),
        employer: null,
        deadline: null,
        changeStamp: null,
        applyUrl: textField(job, "url", where),
        descriptionHtml: null,
        pay: null,
      };
    });
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
