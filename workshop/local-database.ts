import { getPlatformProxy } from "wrangler";
import { isDatabase, type Database } from "../worker/database.ts";
import { listFiles, readText, removeDirectory, repositoryRoot } from "./repository.ts";

export interface LocalDatabase {
  readonly db: Database;
  dispose(): Promise<void>;
}

async function applyMigrations(db: Database): Promise<void> {
  for (const file of listFiles("worker/migrations", (path) => path.endsWith(".sql"))) {
    for (const statement of readText(file).split(/;\s*\n/)) {
      if (statement.trim() !== "") {
        await db.prepare(statement).run();
      }
    }
  }
}

export async function openLocalDatabase(stateName: string): Promise<LocalDatabase> {
  const persist = `.wrangler/test/${stateName}`;
  removeDirectory(persist);
  const proxy = await getPlatformProxy({ configPath: `${repositoryRoot}/wrangler.jsonc`, persist: { path: `${repositoryRoot}/${persist}` } });
  const db: unknown = proxy.env["DB"];
  if (!isDatabase(db)) {
    await proxy.dispose();
    throw new Error("wrangler.jsonc has no DB binding that looks like a database.");
  }
  await applyMigrations(db);
  return { db, dispose: () => proxy.dispose() };
}
