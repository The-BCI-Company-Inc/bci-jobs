import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function readRepositoryText(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

export function repositoryFileExists(relativePath: string): boolean {
  return existsSync(join(process.cwd(), relativePath));
}

export interface InterFiles {
  readonly regular: Uint8Array;
  readonly semibold: Uint8Array;
}

export function readInterFiles(): InterFiles {
  const directory = join(process.cwd(), "node_modules/@fontsource/inter/files");
  return {
    regular: readFileSync(join(directory, "inter-latin-400-normal.woff")),
    semibold: readFileSync(join(directory, "inter-latin-600-normal.woff")),
  };
}
