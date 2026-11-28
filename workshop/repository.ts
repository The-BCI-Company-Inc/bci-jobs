import { readFileSync, readdirSync, statSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export const repositoryRoot = join(import.meta.dirname, "..");

export function readText(path: string): string {
  return readFileSync(join(repositoryRoot, path), "utf8");
}

export function fileExists(path: string): boolean {
  return existsSync(join(repositoryRoot, path));
}

export function listFiles(directory: string, accept: (path: string) => boolean = () => true): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(join(repositoryRoot, current))) {
      const path = join(current, entry);
      if (statSync(join(repositoryRoot, path)).isDirectory()) {
        walk(path);
      } else if (accept(path)) {
        found.push(relative(".", path));
      }
    }
  };
  walk(directory);
  return found.sort();
}

export function readBytes(path: string): Uint8Array | undefined {
  const full = join(repositoryRoot, path);
  return existsSync(full) ? new Uint8Array(readFileSync(full)) : undefined;
}

export function writeText(path: string, content: string): void {
  writeFileSync(join(repositoryRoot, path), content);
}

export function removeDirectory(path: string): void {
  rmSync(join(repositoryRoot, path), { recursive: true, force: true });
}
