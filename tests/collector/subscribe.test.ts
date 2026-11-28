import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { type EmailSender, type Limiter, type OutgoingEmail } from "../../worker/outgoing.ts";
import { handleRequest, type ServeEnvironment } from "../../worker/serve.ts";
import { type MailEnvironment } from "../../worker/subscribe.ts";
import { signToken, verifyToken } from "../../worker/tokens.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

const SCHEME = "https";
const ORIGIN = `${SCHEME}://bci.jobs`;
const SECRET = "test-secret";
const NOW = Date.parse("2026-11-30T12:00:00Z");

let local: LocalDatabase;
let db: Database;
const sent: OutgoingEmail[] = [];
let failSend = false;
let clock = NOW;

const sender: EmailSender = {
  send: (message) => {
    if (failSend) {
      return Promise.reject(new Error("down"));
    }
    sent.push(message);
    return Promise.resolve({ messageId: "m" });
  },
};

function limiter(allowed: number): Limiter & { seen: Map<string, number> } {
  const seen = new Map<string, number>();
  return {
    seen,
    limit: ({ key }) => {
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      return Promise.resolve({ success: count <= allowed });
    },
  };
}

const template = "<html><h1>__HEADING__</h1><div>__BODY__</div></html>";
const assets = { fetch: (request: Request): Promise<Response> => Promise.resolve(new URL(request.url).pathname === "/mail/" ? new Response(template) : new Response("asset")) };

let byAddress = limiter(5);
let byEmail = limiter(1);

function environment(): ServeEnvironment {
  const mail: MailEnvironment = { db, sender, secret: SECRET, byAddress, byEmail, assets, now: () => clock };
  return { assets, db, store: { put: () => Promise.resolve(null), get: () => Promise.resolve(null) }, mail };
}

function post(path: string, body: string, contentType = "application/json", headers: Record<string, string> = {}): Promise<Response> {
  return handleRequest(new Request(`${ORIGIN}${path}`, { method: "POST", body, headers: { "content-type": contentType, ...headers } }), environment());
}

function get(path: string): Promise<Response> {
  return handleRequest(new Request(`${ORIGIN}${path}`), environment());
}

async function subscriberCount(): Promise<number> {
  const row = await db.prepare("SELECT count(*) AS n FROM subscribers").first();
  return typeof row === "object" && row !== null && "n" in row && typeof row.n === "number" ? row.n : -1;
}

function tokenOf(message: OutgoingEmail | undefined): string {
  const link = /https:\/\/bci\.jobs\/confirm\/\?t=([A-Za-z0-9_.-]+)/.exec(message?.text ?? "");
  return link?.[1] ?? "";
}

beforeAll(async () => {
  local = await openLocalDatabase("subscribe");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

describe("asking for the weekly email", () => {
  test("a good request sends one confirmation email and stores nothing", async () => {
    const response = await post("/api/subscribe", JSON.stringify({ email: " Ada@Example.com ", scope: "all", searchQuery: "" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ accepted: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("ada@example.com");
    expect(sent[0]?.from.email).toBe("weekly@bci.jobs");
    expect(tokenOf(sent[0])).not.toBe("");
    expect(await subscriberCount()).toBe(0);
    const events = await listEvents(db, 20);
    expect(JSON.stringify(events)).not.toContain("ada@example.com");
  });

  test("a request that is not an address, not JSON, too big, or not a post is refused and sends nothing", async () => {
    const before = sent.length;
    expect((await post("/api/subscribe", JSON.stringify({ email: "nope", scope: "all", searchQuery: "" }))).status).toBe(400);
    expect((await post("/api/subscribe", JSON.stringify({ email: "a@example.com", scope: "everything", searchQuery: "" }))).status).toBe(400);
    expect((await post("/api/subscribe", "not json")).status).toBe(400);
    expect((await post("/api/subscribe", JSON.stringify({ email: `${"a".repeat(3000)}@example.com`, scope: "all", searchQuery: "" }))).status).toBe(413);
    expect((await get("/api/subscribe")).status).toBe(405);
    expect(sent).toHaveLength(before);
  });

  test("the same address asked for twice in a minute, or too many from one place, is refused and mails nothing", async () => {
    byEmail = limiter(1);
    byAddress = limiter(2);
    const before = sent.length;
    const body = JSON.stringify({ email: "bob@example.com", scope: "all", searchQuery: "" });
    expect((await post("/api/subscribe", body, "application/json", { "cf-connecting-ip": "203.0.113.5" })).status).toBe(200);
    expect((await post("/api/subscribe", body, "application/json", { "cf-connecting-ip": "203.0.113.5" })).status).toBe(429);
    const other = (email: string): string => JSON.stringify({ email, scope: "all", searchQuery: "" });
    expect((await post("/api/subscribe", other("c@example.com"), "application/json", { "cf-connecting-ip": "203.0.113.5" })).status).toBe(429);
    expect(sent).toHaveLength(before + 1);
    byEmail = limiter(1);
    byAddress = limiter(5);
  });

  test("when the mail cannot be sent, the answer says so and nothing is kept", async () => {
    failSend = true;
    const response = await post("/api/subscribe", JSON.stringify({ email: "down@example.com", scope: "all", searchQuery: "" }));
    failSend = false;
    expect(response.status).toBe(502);
    expect(await subscriberCount()).toBe(0);
  });

  test("a saved search is kept as a plain search in the token", async () => {
    await post("/api/subscribe", JSON.stringify({ email: "eve@example.com", scope: "search", searchQuery: "?q=eeg&page=4&sort=old" }));
    const payload = await verifyToken(SECRET, tokenOf(sent.at(-1)), NOW);
    expect(payload).toMatchObject({ k: "confirm", e: "eve@example.com", s: "search", q: "?q=eeg" });
  });
});

describe("confirming", () => {
  test("opening the link shows a button and keeps nothing, so a mail scanner that opens it subscribes no one", async () => {
    const token = tokenOf(sent[0]);
    const response = await get(`/confirm/?t=${token}`);
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain("<button");
    expect(page).toContain('method="post"');
    expect(page).toContain("ada@example.com");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(await subscriberCount()).toBe(0);
  });

  test("pressing the button stores the subscriber, once, and goes to the thank-you page", async () => {
    const token = tokenOf(sent[0]);
    const response = await post("/confirm/", `t=${encodeURIComponent(token)}`, "application/x-www-form-urlencoded");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/joined/");
    expect(await subscriberCount()).toBe(1);
    await post("/confirm/", `t=${encodeURIComponent(token)}`, "application/x-www-form-urlencoded");
    expect(await subscriberCount()).toBe(1);
  });

  test("an expired, altered or wrong-kind token does not subscribe anyone", async () => {
    const token = tokenOf(sent[0]);
    clock = NOW + 8 * 24 * 60 * 60 * 1000;
    expect((await post("/confirm/", `t=${encodeURIComponent(token)}`, "application/x-www-form-urlencoded")).status).toBe(400);
    clock = NOW;
    const altered = `${token.slice(0, -2)}xx`;
    expect((await post("/confirm/", `t=${encodeURIComponent(altered)}`, "application/x-www-form-urlencoded")).status).toBe(400);
    const wrong = await signToken(SECRET, { k: "unsub", i: "x" });
    expect((await get(`/confirm/?t=${wrong}`)).status).toBe(400);
    const forged = await signToken("another-secret", { k: "confirm", e: "mallory@example.com", s: "all", q: "", x: NOW + 1000 });
    expect((await post("/confirm/", `t=${encodeURIComponent(forged)}`, "application/x-www-form-urlencoded")).status).toBe(400);
    expect(await subscriberCount()).toBe(1);
  });

  test("an address with markup in it is shown as text", async () => {
    const token = await signToken(SECRET, { k: "confirm", e: "<img src=x onerror=alert(1)>@example.com", s: "all", q: "", x: NOW + 1000 });
    const page = await (await get(`/confirm/?t=${token}`)).text();
    expect(page).not.toContain("<img src=x");
    expect(page).toContain("&lt;img");
  });
});

describe("unsubscribing", () => {
  async function subscriberId(): Promise<string> {
    const row = await db.prepare("SELECT id FROM subscribers LIMIT 1").first();
    return typeof row === "object" && row !== null && "id" in row && typeof row.id === "string" ? row.id : "";
  }

  test("opening the link shows a button and removes no one", async () => {
    const token = await signToken(SECRET, { k: "unsub", i: await subscriberId() });
    const response = await get(`/unsubscribe/?t=${token}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<button");
    expect(await subscriberCount()).toBe(1);
  });

  test("the mail program's one-click post removes the subscriber, and so does the button", async () => {
    const token = await signToken(SECRET, { k: "unsub", i: await subscriberId() });
    const response = await post(`/unsubscribe/?t=${token}`, "List-Unsubscribe=One-Click", "application/x-www-form-urlencoded");
    expect(response.status).toBe(200);
    expect(await subscriberCount()).toBe(0);
    const again = await post("/unsubscribe/", `t=${encodeURIComponent(token)}`, "application/x-www-form-urlencoded");
    expect(again.status).toBe(200);
  });

  test("a link that is not ours removes no one", async () => {
    await post("/confirm/", `t=${encodeURIComponent(tokenOf(sent[0]))}`, "application/x-www-form-urlencoded");
    const forged = await signToken("another-secret", { k: "unsub", i: await subscriberId() });
    expect((await post(`/unsubscribe/?t=${forged}`, "List-Unsubscribe=One-Click", "application/x-www-form-urlencoded")).status).toBe(400);
    expect(await subscriberCount()).toBe(1);
  });
});

describe("tokens", () => {
  test("a token verifies with its secret only and carries what was put in it", async () => {
    const token = await signToken(SECRET, { k: "unsub", i: "abc" });
    expect(await verifyToken(SECRET, token, NOW)).toMatchObject({ k: "unsub", i: "abc" });
    expect(await verifyToken("other", token, NOW)).toBeNull();
    expect(await verifyToken(SECRET, "garbage", NOW)).toBeNull();
    expect(await verifyToken(SECRET, `${token}.x`, NOW)).toBeNull();
  });
});
