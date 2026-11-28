export interface ObjectStore {
  put(key: string, body: string): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

interface StoredObject {
  text(): Promise<string>;
}

interface Bucket {
  put(key: string, body: string): Promise<unknown>;
  get(key: string): Promise<StoredObject | null>;
}

export function isBucket(value: unknown): value is Bucket {
  return typeof value === "object" && value !== null && "put" in value && typeof value.put === "function" && "get" in value && typeof value.get === "function";
}

export function storeFromBucket(bucket: Bucket): ObjectStore {
  return {
    put: (key, body) => bucket.put(key, body),
    get: async (key) => {
      const found = await bucket.get(key);
      return found === null ? null : found.text();
    },
  };
}
