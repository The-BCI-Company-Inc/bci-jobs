import { DoorError, asFields, asList, textField, textOrNullField } from "./door.ts";

export interface LabPage {
  readonly url: string;
  readonly lab: string | null;
  readonly institution: string | null;
}

export function parseLabPages(raw: unknown): readonly LabPage[] {
  const pages = asList(asFields(raw, "lab pages file")["pages"], "lab pages file.pages").map((entry, index): LabPage => {
    const where = `pages[${index}]`;
    const fields = asFields(entry, where);
    const url = textField(fields, "url", where);
    if (!/^https:\/\/[^\s/?#]+(?:[/?#]\S*)?$/.test(url)) {
      throw new DoorError(`${where}.url`, "expected an https address");
    }
    return { url, lab: textOrNullField(fields, "lab", where), institution: textOrNullField(fields, "institution", where) };
  });
  const seen = new Set<string>();
  for (const page of pages) {
    if (seen.has(page.url)) {
      throw new DoorError(`page ${page.url}`, "appears twice");
    }
    seen.add(page.url);
  }
  return pages;
}
