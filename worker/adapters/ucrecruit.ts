import { DoorError } from "../../src/core/door.ts";
import { deadlineOf } from "../../src/core/extract.ts";
import { feedEntries, plain } from "../../src/core/feed.ts";
import { type Adapter, type Posting } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

export const ucrecruit: Adapter = {
  vendor: "ucrecruit",
  listUrl: (token) => `${vendorOrigin("ucrecruit", token)}/apply.atom`,
  parseList(body) {
    if (!body.includes("<feed")) {
      throw new DoorError("uc recruit feed", "the body is not an Atom feed");
    }
    return feedEntries(body).map((entry, index): Posting => {
      const where = `uc recruit feed[${index}]`;
      const sourceId = entry.link === null ? null : (entry.link.replace(/\/+$/, "").split("/").at(-1) ?? null);
      if (sourceId === null || sourceId === "" || entry.title === null || entry.link === null) {
        throw new DoorError(where, "an entry has no number, title or address");
      }
      const published = entry.published === null ? Number.NaN : Date.parse(entry.published);
      return {
        sourceId,
        title: entry.title,
        place: "",
        remote: false,
        postedOn: Number.isNaN(published) ? null : new Date(published).toISOString().slice(0, 10),
        employer: null,
        deadline: entry.html === null ? null : deadlineOf(plain(entry.html)),
        changeStamp: null,
        applyUrl: entry.link,
        descriptionHtml: entry.html,
        pay: null,
      };
    });
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
