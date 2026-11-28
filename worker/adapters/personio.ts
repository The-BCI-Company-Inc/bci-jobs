import { DoorError } from "../../src/core/door.ts";
import { escapeHtml } from "../../src/core/markup.ts";
import { plainText } from "../../src/core/html-door.ts";
import { dayOf } from "./shared.ts";
import { type Adapter, type Posting } from "./types.ts";
import { vendorOrigin } from "./vendor-hosts.ts";

function unwrap(raw: string): string {
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

function child(block: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block);
  return match === null ? null : unwrap(match[1] ?? "");
}

function descriptionOf(block: string): string | null {
  const sections = [...block.matchAll(/<jobDescription>([\s\S]*?)<\/jobDescription>/g)].map((match) => {
    const name = child(match[1] ?? "", "name");
    const value = child(match[1] ?? "", "value");
    return `${name === null ? "" : `<p><strong>${escapeHtml(plainText(name))}</strong></p>`}${value ?? ""}`;
  });
  return sections.length === 0 ? null : sections.join("");
}

export const personio: Adapter = {
  vendor: "personio",
  listUrl: (token) => `${vendorOrigin("personio", token)}/xml`,
  parseList(body, token) {
    if (!body.includes("<workzag-jobs")) {
      throw new DoorError("personio list", "the body is not a Personio job feed");
    }
    const postings: Posting[] = [];
    for (const [index, match] of [...body.matchAll(/<position>([\s\S]*?)<\/position>/g)].entries()) {
      const block = match[1] ?? "";
      const id = child(block, "id");
      const name = child(block, "name");
      if (id === null || name === null || plainText(name) === "") {
        throw new DoorError(`personio list position[${index}]`, "a position needs an id and a name");
      }
      postings.push({
        sourceId: plainText(id),
        title: plainText(name),
        place: plainText(child(block, "office") ?? ""),
        remote: false,
        postedOn: dayOf(child(block, "createdAt")),
        employer: null,
        deadline: null,
        changeStamp: null,
        applyUrl: `${vendorOrigin("personio", token)}/job/${plainText(id)}`,
        descriptionHtml: descriptionOf(block),
        pay: null,
      });
    }
    return postings;
  },
  detailUrl: () => null,
  parseDetail: () => null,
};
