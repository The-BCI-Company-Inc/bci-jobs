import { escapeHtml } from "../../src/core/markup.ts";
import { asFields, asList, textField } from "../../src/core/door.ts";
import { dayOf, listAt, optionalText, parseJson, sourceIdOf } from "./shared.ts";
import { type Adapter } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

function assembled(job: Readonly<Record<string, unknown>>, where: string): string | null {
  const parts: string[] = [];
  const opening = optionalText(job, "description", where);
  if (opening !== null) {
    parts.push(opening);
  }
  const lists = job["lists"] === undefined || job["lists"] === null ? [] : asList(job["lists"], `${where}.lists`);
  for (const [index, item] of lists.entries()) {
    const section = asFields(item, `${where}.lists[${index}]`);
    const heading = optionalText(section, "text", `${where}.lists[${index}]`);
    const content = optionalText(section, "content", `${where}.lists[${index}]`);
    if (heading !== null) {
      parts.push(`<p><strong>${escapeHtml(heading)}</strong></p>`);
    }
    if (content !== null) {
      parts.push(`<ul>${content}</ul>`);
    }
  }
  const closing = optionalText(job, "additional", where);
  if (closing !== null) {
    parts.push(closing);
  }
  return parts.length === 0 ? null : parts.join("");
}

export const lever: Adapter = {
  vendor: "lever",
  listUrl: (token) => `${vendorOrigin("lever", token)}/v0/postings/${token}?mode=json`,
  parseList(body) {
    return listAt(parseJson(body, "lever list"), null, "lever list").map((job, index) => {
      const where = `lever list[${index}]`;
      const categories = job["categories"] === undefined || job["categories"] === null ? {} : asFields(job["categories"], `${where}.categories`);
      return {
        sourceId: sourceIdOf(job, "id", where),
        title: textField(job, "text", where),
        place: optionalText(categories, "location", `${where}.categories`) ?? "",
        remote: job["workplaceType"] === "remote",
        postedOn: dayOf(job["createdAt"]),
        employer: null,
        deadline: null,
        changeStamp: null,
        applyUrl: textField(job, "hostedUrl", where),
        descriptionHtml: assembled(job, where),
        pay: null,
      };
    });
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
