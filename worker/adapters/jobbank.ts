import { DoorError } from "../../src/core/door.ts";
import { deadlineOf } from "../../src/core/extract.ts";
import { feedEntries, plain } from "../../src/core/feed.ts";
import { institutionOf } from "../../src/core/registry.ts";
import { type Adapter, type Posting } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

const DASH = /\s+[–—-]\s+/;

function commaParts(text: string): string[] {
  return text.split(",").map((part) => part.trim()).filter((part) => part !== "");
}

export function employerAndPlace(title: string): { employer: string | null; place: string } {
  const segments = title.split(DASH).map((segment) => segment.trim());
  const last = segments.length >= 2 ? (segments.at(-1) ?? "") : title;
  const parts = commaParts(last);
  const found = institutionOf(last);
  const named = found?.name ?? (segments.length >= 2 ? (parts[0] ?? null) : null);
  if (named === null) {
    return { employer: null, place: "" };
  }
  const employer = (named.split(/\bat the\s+/i).at(-1) ?? named).trim();
  const index = parts.findIndex((part) => part === named);
  const place = index < 0 ? "" : parts.slice(index + 1).join(", ");
  return { employer: employer === "" ? null : employer, place };
}

function postIdOf(guid: string): string | null {
  const found = /[?&]p=(\d+)/.exec(guid);
  return found?.[1] ?? null;
}

function withoutTracking(link: string): string {
  const [address = ""] = link.split("?");
  return address;
}

export const jobbank: Adapter = {
  vendor: "jobbank",
  listUrl: () => `${vendorOrigin("jobbank", "feed")}/category/job-bank/feed/`,
  parseList(body) {
    if (!body.includes("<rss")) {
      throw new DoorError("job bank feed", "the body is not an RSS feed");
    }
    return feedEntries(body).flatMap((entry, index): Posting[] => {
      const where = `job bank feed[${index}]`;
      const sourceId = entry.id === null ? null : postIdOf(entry.id);
      if (sourceId === null || entry.title === null || entry.link === null) {
        throw new DoorError(where, "an entry has no post number, title or address");
      }
      const text = entry.html === null ? "" : plain(entry.html);
      const located = employerAndPlace(entry.title);
      const published = entry.published === null ? Number.NaN : Date.parse(entry.published);
      return [
        {
          sourceId,
          title: entry.title,
          place: located.place,
          remote: false,
          postedOn: Number.isNaN(published) ? null : new Date(published).toISOString().slice(0, 10),
          employer: located.employer,
          deadline: deadlineOf(text),
          changeStamp: null,
          applyUrl: withoutTracking(entry.link),
          descriptionHtml: entry.html,
          pay: null,
        },
      ];
    });
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
