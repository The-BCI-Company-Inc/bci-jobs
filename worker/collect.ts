import { type Database } from "./database.ts";
import { recordEvent } from "./events.ts";

export const NO_SOURCES_YET = 0;

export interface CollectionRun {
  readonly at: string;
  readonly sources: number;
}

export async function collect(db: Database, at: string): Promise<CollectionRun> {
  await recordEvent(db, { at, kind: "collector.tick", roleId: null, detail: { sources: NO_SOURCES_YET } });
  return { at, sources: NO_SOURCES_YET };
}
