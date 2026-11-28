import { type ObjectStore } from "../../worker/object-store.ts";

export function memoryStore(): ObjectStore & { readonly keys: () => string[] } {
  const objects = new Map<string, string>();
  return {
    put: (key, body) => Promise.resolve(objects.set(key, body)),
    get: (key) => Promise.resolve(objects.get(key) ?? null),
    keys: () => [...objects.keys()],
  };
}
