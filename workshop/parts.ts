export interface Part {
  readonly name: string;
  readonly path: string;
  readonly holds: string;
  readonly uses: readonly string[];
  readonly packages: readonly string[];
}

export interface PartsTable {
  readonly parts: readonly Part[];
  readonly rootFiles: Readonly<Record<string, string>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === "string")) {
    throw new Error(`parts.json: ${what} must be a list of strings`);
  }
  return value;
}

function text(record: Record<string, unknown>, key: string, what: string): string {
  const value = record[key];
  if (typeof value !== "string" || value === "") {
    throw new Error(`parts.json: ${what} needs a non-empty "${key}"`);
  }
  return value;
}

export function parsePartsTable(raw: unknown): PartsTable {
  if (!isRecord(raw) || !Array.isArray(raw["parts"]) || !isRecord(raw["rootFiles"])) {
    throw new Error('parts.json: expected { "parts": [...], "rootFiles": {...} }');
  }
  const parts = raw["parts"].map((item: unknown): Part => {
    if (!isRecord(item)) {
      throw new Error("parts.json: each part must be an object");
    }
    const name = text(item, "name", "a part");
    return {
      name,
      path: text(item, "path", name),
      holds: text(item, "holds", name),
      uses: strings(item["uses"], `${name}.uses`),
      packages: strings(item["packages"], `${name}.packages`),
    };
  });
  const names = new Set(parts.map((part) => part.name));
  for (const part of parts) {
    for (const used of part.uses) {
      if (!names.has(used)) {
        throw new Error(`parts.json: ${part.name} uses "${used}", which is not a part`);
      }
    }
  }
  const rootFiles: Record<string, string> = {};
  for (const [file, partName] of Object.entries(raw["rootFiles"])) {
    if (typeof partName !== "string" || !names.has(partName)) {
      throw new Error(`parts.json: root file ${file} names a part that does not exist`);
    }
    rootFiles[file] = partName;
  }
  return { parts, rootFiles };
}

export function partOfFile(table: PartsTable, file: string): Part | undefined {
  const rootMatch = Object.entries(table.rootFiles).find(([root]) => file === root || file.startsWith(`${root}/`));
  if (rootMatch !== undefined) {
    return table.parts.find((part) => part.name === rootMatch[1]);
  }
  return table.parts.find((part) => part.path !== "." && (file === part.path || file.startsWith(`${part.path}/`)));
}

export function packageAllowed(part: Part, specifier: string): boolean {
  return part.packages.some((allowed) => (allowed.endsWith("*") ? specifier.startsWith(allowed.slice(0, -1)) : specifier === allowed));
}

export function packageName(specifier: string): string {
  if (specifier.startsWith("node:")) {
    return specifier;
  }
  const segments = specifier.split("/");
  const first = segments[0] ?? specifier;
  return first.startsWith("@") ? segments.slice(0, 2).join("/") : first;
}
