import { DoorError, asFields, asList, textField } from "./door.ts";

export interface Board {
  readonly token: string;
  readonly name: string;
  readonly sitemap: string;
  readonly jobPath: string;
}

export interface Refusal {
  readonly host: string;
  readonly reason: string;
}

export interface Boards {
  readonly boards: readonly Board[];
  readonly refused: readonly Refusal[];
}

export function parseBoards(raw: unknown): Boards {
  const file = asFields(raw, "board hosts file");
  const boards = asList(file["boards"], "board hosts file.boards").map((entry, index): Board => {
    const where = `boards[${index}]`;
    const fields = asFields(entry, where);
    const sitemap = textField(fields, "sitemap", where);
    if (!/^https:\/\/[^\s/]+\//.test(sitemap)) {
      throw new DoorError(`${where}.sitemap`, "expected an https address");
    }
    const jobPath = textField(fields, "jobPath", where);
    try {
      new RegExp(jobPath);
    } catch {
      throw new DoorError(`${where}.jobPath`, "expected a pattern with the board's number and its slug as two groups");
    }
    return { token: textField(fields, "token", where), name: textField(fields, "name", where), sitemap, jobPath };
  });
  const refused = asList(file["refused"], "board hosts file.refused").map((entry, index): Refusal => {
    const where = `refused[${index}]`;
    const fields = asFields(entry, where);
    return { host: textField(fields, "host", where).toLowerCase(), reason: textField(fields, "reason", where) };
  });
  const tokens = new Set<string>();
  for (const board of boards) {
    const host = board.sitemap.split("/")[2]?.toLowerCase() ?? "";
    if (tokens.has(board.token)) {
      throw new DoorError(`board ${board.token}`, "appears twice");
    }
    tokens.add(board.token);
    if (refused.some((refusal) => refusal.host === host)) {
      throw new DoorError(`board ${board.token}`, `its host ${host} is on the refused list`);
    }
  }
  return { boards, refused };
}
