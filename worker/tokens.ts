import { asFields, type Fields } from "../src/core/door.ts";

export type TokenPayload = Readonly<Record<string, string | number>>;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) {
    return null;
  }
  const padded = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function keyFor(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signToken(secret: string, payload: TokenPayload): Promise<string> {
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await keyFor(secret), new TextEncoder().encode(body)));
  return `${body}.${toBase64Url(signature)}`;
}

export async function verifyToken(secret: string, token: string, nowMilliseconds: number): Promise<Fields | null> {
  const parts = token.split(".");
  const body = parts[0];
  const signature = parts[1];
  if (parts.length !== 2 || body === undefined || signature === undefined) {
    return null;
  }
  const signatureBytes = fromBase64Url(signature);
  if (signatureBytes === null || toBase64Url(signatureBytes) !== signature || !(await crypto.subtle.verify("HMAC", await keyFor(secret), signatureBytes, new TextEncoder().encode(body)))) {
    return null;
  }
  const bodyBytes = fromBase64Url(body);
  if (bodyBytes === null || toBase64Url(bodyBytes) !== body) {
    return null;
  }
  try {
    const payload = asFields(JSON.parse(new TextDecoder().decode(bodyBytes)), "token");
    const expires = payload["x"];
    return typeof expires === "number" && expires < nowMilliseconds ? null : payload;
  } catch {
    return null;
  }
}

export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
