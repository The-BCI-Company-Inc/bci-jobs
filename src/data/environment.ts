export function readEnvironment(name: string): string | undefined {
  return process.env[name];
}

export function environmentWith(extra: Readonly<Record<string, string>>): Record<string, string | undefined> {
  return { ...process.env, ...extra };
}
