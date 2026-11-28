import { describe, expect, test } from "vitest";
import { ESLint } from "eslint";

const linter = new ESLint();

async function messagesFor(source: string, filePath: string): Promise<{ ruleId: string | null; message: string }[]> {
  const results = await linter.lintText(source, { filePath });
  return results.flatMap((result) => result.messages.map((message) => ({ ruleId: message.ruleId, message: message.message })));
}

const product = "src/core/dates.ts";

describe("code the repository refuses", () => {
  test("a comment is refused, and the message says to rename or restructure", async () => {
    const messages = await messagesFor("export const planted = 1; // explains itself\n", product);
    expect(messages.find((m) => m.ruleId === "atlas/refuse-comments")?.message).toContain("Rename the thing");
  });

  test("an HTML comment in a page template is refused", async () => {
    const messages = await messagesFor("---\n---\n<!-- explains itself -->\n<p>x</p>\n", "src/pages/404.astro");
    expect(messages.map((m) => m.ruleId)).toContain("atlas/refuse-comments");
  });

  test("a type cast is refused", async () => {
    const messages = await messagesFor("const raw: unknown = 1;\nexport const planted = raw as number;\n", product);
    expect(messages.map((m) => m.ruleId)).toContain("@typescript-eslint/consistent-type-assertions");
  });

  test("a non-null assertion is refused", async () => {
    const messages = await messagesFor("const list: number[] = [];\nexport const planted = list[0]!;\n", product);
    expect(messages.map((m) => m.ruleId)).toContain("@typescript-eslint/no-non-null-assertion");
  });

  test("an explicit any is refused", async () => {
    const messages = await messagesFor("export const planted: any = 1;\n", product);
    expect(messages.map((m) => m.ruleId)).toContain("@typescript-eslint/no-explicit-any");
  });

  test("switching a rule off inline has no effect", async () => {
    const messages = await messagesFor("/* eslint-disable */\nexport const planted: any = 1;\n", product);
    expect(messages.map((m) => m.ruleId)).toContain("@typescript-eslint/no-explicit-any");
  });

  test("a switch that misses a case is refused", async () => {
    const messages = await messagesFor('type Kind = "a" | "b";\nexport function planted(kind: Kind): number {\n  switch (kind) {\n    case "a":\n      return 1;\n  }\n  return 0;\n}\n', product);
    expect(messages.map((m) => m.ruleId)).toContain("@typescript-eslint/switch-exhaustiveness-check");
  });
});

describe("one module for each raw tool", () => {
  test("a raw fetch outside the loader is refused, and the message names the loader", async () => {
    const messages = await messagesFor('export const planted = fetch("/roles.json");\n', "src/browser/dom.ts");
    expect(messages.find((m) => m.ruleId === "no-restricted-globals")?.message).toContain("src/browser/load-roles.ts");
  });

  test("window.fetch outside the loader is refused", async () => {
    const messages = await messagesFor('export const planted = window.fetch("/roles.json");\n', "src/browser/dom.ts");
    expect(messages.map((m) => m.ruleId)).toContain("no-restricted-properties");
  });

  test("the loader itself may fetch", async () => {
    const messages = await messagesFor('export const planted = fetch("/roles.json");\n', "src/browser/load-roles.ts");
    expect(messages.filter((m) => m.ruleId === "no-restricted-globals")).toEqual([]);
  });

  test("child_process outside the runner is refused, and the message names the runner", async () => {
    const messages = await messagesFor('import { spawnSync } from "node:child_process";\nexport const planted = spawnSync;\n', "workshop/repository.ts");
    expect(messages.find((m) => m.ruleId === "no-restricted-imports")?.message).toContain("workshop/run.ts");
  });

  test("process.env outside the environment module is refused", async () => {
    const messages = await messagesFor('export const planted = process.env["HOME"];\n', "src/data/source.ts");
    expect(messages.find((m) => m.ruleId === "no-restricted-syntax")?.message).toContain("src/data/environment.ts");
  });

  test("files read from product code outside the files module are refused", async () => {
    const messages = await messagesFor('import { readFileSync } from "node:fs";\nexport const planted = readFileSync;\n', "src/data/source.ts");
    expect(messages.find((m) => m.ruleId === "no-restricted-imports")?.message).toContain("src/data/files.ts");
  });
});

describe("a test never reads source text", () => {
  test("a test that imports a file system module is refused", async () => {
    const messages = await messagesFor('import { readFileSync } from "node:fs";\nexport const planted = readFileSync;\n', "tests/rules.test.ts");
    expect(messages.map((m) => m.ruleId)).toContain("no-restricted-imports");
  });

  test("importing any file as raw text is refused", async () => {
    const messages = await messagesFor('import source from "../src/core/dates.ts?raw";\nexport const planted = source;\n', "tests/rules.test.ts");
    expect(messages.find((m) => m.ruleId === "no-restricted-imports")?.message).toContain("never the source text");
  });
});

describe("the page keeps nothing and asks nobody", () => {
  test("a third-party host in code is refused", async () => {
    const messages = await messagesFor('export const planted = "https://fonts.googleapis.com/css2?family=Inter";\n', product);
    expect(messages.find((m) => m.ruleId === "no-restricted-syntax")?.message).toContain("third-party host");
  });

  test("a third-party host inside a template string is refused", async () => {
    const messages = await messagesFor("export const planted = `https://cdn.example.net/${1}.js`;\n", product);
    expect(messages.map((m) => m.ruleId)).toContain("no-restricted-syntax");
  });

  test("the maintainer's own address is allowed", async () => {
    const messages = await messagesFor('export const planted = "https://bci.inc";\n', product);
    expect(messages.filter((m) => m.ruleId === "no-restricted-syntax")).toEqual([]);
  });

  test("a cookie is refused", async () => {
    const messages = await messagesFor('export function planted(): void {\n  document.cookie = "a=1";\n}\n', "src/browser/dom.ts");
    expect(messages.find((m) => m.ruleId === "no-restricted-syntax")?.message).toContain("No cookie");
  });

  test("browser storage is refused", async () => {
    const messages = await messagesFor('export function planted(): void {\n  localStorage.setItem("a", "1");\n}\n', "src/browser/dom.ts");
    expect(messages.map((m) => m.ruleId)).toContain("no-restricted-globals");
  });
});
