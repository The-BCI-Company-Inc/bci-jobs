import { getPlatformProxy } from "wrangler";
import { isDatabase, type Database } from "../worker/database.ts";
import { removeDirectory, repositoryRoot } from "./repository.ts";
import { run } from "./run.ts";

export interface LocalDatabase {
  readonly db: Database;
  dispose(): Promise<void>;
}

export async function openLocalDatabase(stateName: string): Promise<LocalDatabase> {
  const persist = `.wrangler/test/${stateName}`;
  removeDirectory(persist);
  const applied = run("pnpm", ["exec", "wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", persist]);
  if (!applied.ok) {
    throw new Error(`Applying the migrations to the local database failed:\n${applied.output}`);
  }
  const proxy = await getPlatformProxy({ configPath: `${repositoryRoot}/wrangler.jsonc`, persist: { path: `${repositoryRoot}/${persist}/v3` } });
  const db: unknown = proxy.env["DB"];
  if (!isDatabase(db)) {
    await proxy.dispose();
    throw new Error("wrangler.jsonc has no DB binding that looks like a database.");
  }
  return { db, dispose: () => proxy.dispose() };
}
