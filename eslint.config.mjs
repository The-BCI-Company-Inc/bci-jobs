import js from "@eslint/js";
import tseslint from "typescript-eslint";
import astro from "eslint-plugin-astro";

const refuseComments = {
  meta: {
    type: "problem",
    messages: {
      comment: "Comments are refused here. Rename the thing so it says what it is, restructure it, or turn the rule into a check.",
      templateComment: "HTML comments are refused here. Rename or restructure instead of explaining.",
    },
    schema: [],
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          context.report({ loc: comment.loc, messageId: "comment" });
        }
        if (context.filename.endsWith(".astro") && context.sourceCode.text.includes("<!--")) {
          context.report({ loc: { line: 1, column: 0 }, messageId: "templateComment" });
        }
      },
    };
  },
};

const hostPattern = String.raw`^https?:\/\/(?!(www\.)?bci\.(inc|jobs)(\/|$)|www\.(w3|sitemaps)\.org\/|schema\.org(\/|$)|creativecommons\.org\/|example\.com\/)`;

const noThirdPartyHost = {
  selector: `Literal[value=/${hostPattern}/]`,
  message:
    "A third-party host is refused in product code. A page makes no request to another host: self-host the file, or link out with a plain link whose address is data.",
};
const noThirdPartyHostInTemplate = {
  selector: `TemplateElement[value.cooked=/${hostPattern}/]`,
  message: noThirdPartyHost.message,
};
const noCookie = {
  selector: 'MemberExpression[object.name="document"][property.name="cookie"]',
  message: "No cookie is set or read. The site keeps nothing about a visitor.",
};
const noProcessEnvironment = {
  selector: 'MemberExpression[object.name="process"][property.name="env"]',
  message: "Read the environment only through src/data/environment.ts (readEnvironment), the one module that may.",
};

const storageNames = ["localStorage", "sessionStorage", "indexedDB", "caches"];
const storageMessage = "No browser storage. The site keeps nothing about a visitor; keep state in the address.";

function restrictedGlobals(allowFetch) {
  const names = allowFetch ? storageNames : [...storageNames, "fetch"];
  return names.map((name) => ({
    name,
    message: name === "fetch" ? "Raw fetch is refused here. Load data through src/browser/load-roles.ts, the one module that may fetch." : storageMessage,
  }));
}

function restrictedProperties(allowFetch) {
  const names = allowFetch ? storageNames : [...storageNames, "fetch"];
  return ["window", "globalThis", "self"].flatMap((object) =>
    names.map((property) => ({
      object,
      property,
      message: property === "fetch" ? "Raw fetch is refused here. Load data through src/browser/load-roles.ts." : storageMessage,
    })),
  );
}

function syntaxRules({ allowEnvironment }) {
  return ["error", noThirdPartyHost, noThirdPartyHostInTemplate, noCookie, ...(allowEnvironment ? [] : [noProcessEnvironment])];
}

const childProcessImports = ["child_process", "node:child_process"].map((name) => ({
  name,
  message: "Run a program only through workshop/run.ts (run), the one way to run a program.",
}));
const fileImports = ["fs", "node:fs", "fs/promises", "node:fs/promises"].map((name) => ({
  name,
  message: "Read files only through src/data/files.ts in product code, or workshop/repository.ts in the workshop.",
}));
const rawImportPattern = {
  group: ["*?raw"],
  message: "Importing a file as text is refused: a check or a test must run the thing and read what comes out, never the source text.",
};

function importRules({ allowChildProcess, allowFiles, refuseFilesInTests }) {
  const paths = [...(allowChildProcess ? [] : childProcessImports), ...(allowFiles && !refuseFilesInTests ? [] : fileImports)];
  return ["error", { paths, patterns: [rawImportPattern] }];
}

const sourceRules = {
  "atlas/refuse-comments": "error",
  "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "never" }],
  "@typescript-eslint/no-explicit-any": "error",
  "@typescript-eslint/no-non-null-assertion": "error",
  "@typescript-eslint/no-floating-promises": "error",
  "@typescript-eslint/switch-exhaustiveness-check": "error",
  "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
  "@typescript-eslint/no-deprecated": "error",
  "@typescript-eslint/explicit-module-boundary-types": "error",
  "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "separate-type-imports" }],
  "no-restricted-globals": ["error", ...restrictedGlobals(false)],
  "no-restricted-properties": ["error", ...restrictedProperties(false)],
  "no-restricted-syntax": syntaxRules({ allowEnvironment: false }),
  "no-restricted-imports": importRules({ allowChildProcess: false, allowFiles: false, refuseFilesInTests: false }),
};

const astroTemplatesAreTypedByAstroCheck = { "@typescript-eslint/no-unsafe-return": "off" };

export default tseslint.config(
  { ignores: ["node_modules/**", "dist/**", ".astro/**", ".wrangler/**", "eslint.config.mjs", ".scratch/**", "docs/pictures/**", "worker-configuration.d.ts"] },
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  ...astro.configs["flat/recommended"],
  {
    files: ["**/*.ts"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { atlas: { rules: { "refuse-comments": refuseComments } } },
    rules: sourceRules,
  },
  {
    files: ["**/*.astro"],
    plugins: { atlas: { rules: { "refuse-comments": refuseComments } } },
    languageOptions: { parser: astro.parser, parserOptions: { parser: tseslint.parser, extraFileExtensions: [".astro"], project: ["./tsconfig.json"], tsconfigRootDir: import.meta.dirname } },
    rules: { ...sourceRules, ...astroTemplatesAreTypedByAstroCheck },
  },
  {
    files: ["workshop/**/*.ts", "tests/**/*.ts", "astro.config.ts", "vitest.config.ts"],
    rules: {
      "no-restricted-imports": importRules({ allowChildProcess: false, allowFiles: true, refuseFilesInTests: false }),
    },
  },
  {
    files: ["tests/**/*.ts", "src/**/*.test.ts"],
    rules: {
      "no-restricted-imports": importRules({ allowChildProcess: false, allowFiles: false, refuseFilesInTests: true }),
    },
  },
  {
    files: ["src/data/files.ts"],
    rules: { "no-restricted-imports": importRules({ allowChildProcess: false, allowFiles: true, refuseFilesInTests: false }) },
  },
  {
    files: ["workshop/run.ts"],
    rules: { "no-restricted-imports": importRules({ allowChildProcess: true, allowFiles: true, refuseFilesInTests: false }) },
  },
  {
    files: ["worker/adapters/vendor-hosts.ts", "worker/outside-hosts.ts", "workshop/live-fetch.ts"],
    rules: { "no-restricted-syntax": ["error", noCookie, noProcessEnvironment] },
  },
  {
    files: ["src/data/environment.ts"],
    rules: { "no-restricted-syntax": syntaxRules({ allowEnvironment: true }) },
  },
  {
    files: ["src/browser/load-roles.ts", "worker/index.ts", "worker/runtime.ts", "workshop/live-fetch.ts", "workshop/check-feeds-from-worker.ts", "src/adapters/subscribe.ts", "src/adapters/lab-post.ts"],
    rules: {
      "no-restricted-globals": ["error", ...restrictedGlobals(true)],
      "no-restricted-properties": ["error", ...restrictedProperties(true)],
    },
  },
);
