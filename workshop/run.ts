import { spawnSync } from "node:child_process";
import { environmentWith } from "../src/data/environment.ts";

export interface RunResult {
  readonly ok: boolean;
  readonly output: string;
}

export function run(command: string, args: readonly string[], extraEnvironment: Readonly<Record<string, string>> = {}): RunResult {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: environmentWith(extraEnvironment),
    maxBuffer: 64 * 1024 * 1024,
  });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
}
