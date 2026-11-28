import { describe, expect, test } from "vitest";
import channelsFile from "../../data/shadow-channels.json";
import jobBank from "../../fixtures/academic/jobbank-feed.json";
import ucsf from "../../fixtures/academic/uc-recruit-ucsf.json";
import { expandedUrl, itemsOf, looksLikeBci, parseChannels, type Channel } from "../../src/core/shadow.ts";
import { PoliteClient, type TransportResponse } from "../../worker/conduct.ts";
import { listEvents } from "../../worker/events.ts";
import { handleRequest } from "../../worker/serve.ts";
import { runShadow, sha256Hex, shadowSummary } from "../../worker/shadow.ts";
import { openLocalDatabase } from "../../workshop/local-database.ts";
import { memoryStore } from "../collector/memory-store.ts";

const feed: Channel = { id: "bci-society-jobbank", kind: "feed", url: jobBank.url, linkPattern: null };
const atom: Channel = { id: "uc-recruit-ucsf", kind: "feed", url: ucsf.url, linkPattern: null };

describe("the channels are data, and read as typed fields", () => {
  test("the real list parses, every id once, every address https", () => {
    const channels = parseChannels(channelsFile);
    expect(channels.length).toBeGreaterThanOrEqual(14);
    expect(channels.map((channel) => channel.id)).toContain("bci-society-jobbank");
    expect(channels.filter((channel) => channel.id.startsWith("uc-recruit-"))).toHaveLength(10);
  });

  test("an address that is not https, a kind that does not exist and a repeated id are refused", () => {
    const one = (over: Record<string, unknown>): unknown => ({ channels: [{ id: "a", kind: "feed", url: "https://example.com/feed", ...over }] });
    expect(() => parseChannels(one({ url: "http://example.com/feed" }))).toThrow("https");
    expect(() => parseChannels(one({ kind: "scrape" }))).toThrow("kind");
    const entry = { id: "a", kind: "feed", url: "https://example.com/feed" };
    expect(() => parseChannels({ channels: [entry] })).not.toThrow();
    expect(() => parseChannels({ channels: [entry, entry] })).toThrow("appears twice");
  });

  test("the month in a list address is today's", () => {
    expect(expandedUrl("https://example.com/{year}/{month}/", "2026-11-28T04:30:00Z")).toBe("https://example.com/2026/11/");
    expect(expandedUrl("https://example.com/{year}/{month}/", "2026-03-02T04:30:00Z")).toBe("https://example.com/2026/3/");
    expect(expandedUrl("https://example.com/{year}-{monthName}/", "2026-11-28T04:30:00Z")).toBe("https://example.com/2026-November/");
  });
});

describe("what each kind of channel yields", () => {
  test("the real Job Bank feed gives its six posts with their dates", () => {
    const items = itemsOf(feed, jobBank.body);
    expect(items).toHaveLength(6);
    expect(items[0]?.title).toContain("Slutzky Neuroprosthetics Laboratory");
    expect(items[0]?.published).toBe("Wed, 04 Nov 2026 18:30:02 +0000");
    expect(items.every((item) => new URL(item.key).host === "bcisociety.org")).toBe(true);
  });

  test("the real UC Recruit Atom feed gives its entries with their addresses", () => {
    const items = itemsOf(atom, ucsf.body);
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(items.every((item) => new URL(item.key).host === "aprecruit.ucsf.edu")).toBe(true);
  });

  test("a sitemap gives its addresses with the last change, and a list index gives only the links its pattern names", () => {
    const sitemap: Channel = { id: "s", kind: "sitemap", url: "https://example.com/sitemap.xml", linkPattern: null };
    expect(itemsOf(sitemap, "<urlset><url><loc>https://example.com/job/1/postdoc-in-brain-computer-interfaces</loc><lastmod>2026-11-20</lastmod></url></urlset>")).toEqual([
      { key: "https://example.com/job/1/postdoc-in-brain-computer-interfaces", title: "postdoc in brain computer interfaces", published: "2026-11-20" },
    ]);
    const links: Channel = { id: "l", kind: "links", url: "https://example.com/", linkPattern: "/thread/" };
    expect(itemsOf(links, '<a href="/thread/a/">Postdoc, BCI</a><a href="/about/">About</a><a href="/thread/b/"></a>')).toEqual([{ key: "/thread/a/", title: "Postdoc, BCI", published: null }]);
  });

  test("only what looks like BCI work is kept", () => {
    expect(looksLikeBci({ key: "https://example.com/1", title: "Postdoctoral fellow, speech decoding BCI", published: null })).toBe(true);
    expect(looksLikeBci({ key: "https://example.com/2", title: "Lecturer in medieval history", published: null })).toBe(false);
  });
});

describe("one daily read of every channel", () => {
  const FIRST = "2026-11-28T04:30:00Z";
  const SECOND = "2026-11-29T04:30:00Z";

  class Internet {
    readonly answers = new Map<string, { status: number; body: string }>();
    readonly calls: string[] = [];
    client(): PoliteClient {
      return new PoliteClient({ now: () => 0, sleep: () => Promise.resolve() }, (url): Promise<TransportResponse> => {
        this.calls.push(url);
        const answer = this.answers.get(url) ?? { status: 404, body: "" };
        return Promise.resolve({ status: answer.status, header: () => null, text: () => Promise.resolve(answer.body) });
      });
    }
  }

  test("a feed that gains a post between two days adds one item, and the day it was first seen is kept", async () => {
    const clean = await openLocalDatabase("shadow-change");
    try {
      const store = memoryStore();
      const internet = new Internet();
      internet.answers.set(jobBank.url, { status: 200, body: jobBank.body });
      const context = { db: clean.db, store, channels: [feed], makeClient: () => internet.client(), hash: sha256Hex };
      const first = await runShadow(context, FIRST);
      expect(first).toMatchObject({ read: 1, stopped: 0 });
      const before = first.newItems;
      expect(before).toBeGreaterThan(0);

      const extra = '<item><title>Postdoc, new brain-computer interface lab</title><link>https://example.com/new-post/</link><pubDate>Sat, 28 Nov 2026 12:00:00 +0000</pubDate></item>';
      internet.answers.set(jobBank.url, { status: 200, body: jobBank.body.replace("</channel>", `${extra}</channel>`) });
      const second = await runShadow(context, SECOND);
      expect(second.newItems).toBe(1);
      const row = await clean.db.prepare("SELECT first_seen, last_seen FROM shadow_items WHERE item_key = 'https://example.com/new-post/'").first();
      expect(row).toEqual({ first_seen: "2026-11-29", last_seen: "2026-11-29" });
      const old = await clean.db.prepare("SELECT first_seen, last_seen FROM shadow_items WHERE item_key LIKE '%slutzky%' LIMIT 1").first();
      expect(old).toEqual({ first_seen: "2026-11-28", last_seen: "2026-11-29" });
      expect(store.keys()).toEqual(["shadow/academic/2026-11-28/bci-society-jobbank.txt", "shadow/academic/2026-11-29/bci-society-jobbank.txt"]);
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("an unchanged feed is read again but its body is not stored twice", async () => {
    const clean = await openLocalDatabase("shadow-same");
    try {
      const store = memoryStore();
      const internet = new Internet();
      internet.answers.set(jobBank.url, { status: 200, body: jobBank.body });
      const context = { db: clean.db, store, channels: [feed], makeClient: () => internet.client(), hash: sha256Hex };
      await runShadow(context, FIRST);
      const again = await runShadow(context, SECOND);
      expect(again.newItems).toBe(0);
      expect(store.keys()).toEqual(["shadow/academic/2026-11-28/bci-society-jobbank.txt"]);
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("a host that answers 429 is stopped for the day and said so; nothing it holds is read; no role is published", async () => {
    const clean = await openLocalDatabase("shadow-stopped");
    try {
      const internet = new Internet();
      internet.answers.set(jobBank.url, { status: 200, body: jobBank.body });
      internet.answers.set(ucsf.url, { status: 429, body: "slow down" });
      const second: Channel = { id: "uc-recruit-ucsf-again", kind: "feed", url: `${ucsf.url}?again=1`, linkPattern: null };
      const context = { db: clean.db, store: memoryStore(), channels: [feed, atom, second], makeClient: () => internet.client(), hash: sha256Hex };
      const run = await runShadow(context, FIRST);
      expect(run).toMatchObject({ read: 1, stopped: 2 });
      expect(internet.calls.filter((url) => url.includes("aprecruit.ucsf.edu") && !url.endsWith("/robots.txt"))).toEqual([ucsf.url]);
      const events = await listEvents(clean.db, 20);
      expect(events.filter((entry) => entry.kind === "shadow.stopped").map((entry) => entry.detail)).toEqual([
        { channel: "uc-recruit-ucsf-again", status: 429 },
        { channel: "uc-recruit-ucsf", status: 429 },
      ]);
      expect((await clean.db.prepare("SELECT COUNT(*) AS n FROM roles").first())).toEqual({ n: 0 });
      expect((await clean.db.prepare("SELECT snapshot_key FROM pointer WHERE name = 'published'").first())).toEqual({ snapshot_key: null });
      const summary = await shadowSummary(clean.db);
      expect(summary.items).toBeGreaterThan(0);
      expect(summary).toEqual({ day: "2026-11-28", read: 1, stopped: 2, items: summary.items });
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("a list page's relative links are kept as full addresses", async () => {
    const clean = await openLocalDatabase("shadow-links");
    try {
      const internet = new Internet();
      const list: Channel = { id: "list", kind: "links", url: "https://example.com/archive/2026/date.html", linkPattern: "\\d+\\.html$" };
      internet.answers.set(list.url, { status: 200, body: '<a href="018814.html">[List] Postdoc in brain-computer interfaces</a><a href="author.html">author</a>' });
      await runShadow({ db: clean.db, store: memoryStore(), channels: [list], makeClient: () => internet.client(), hash: sha256Hex }, FIRST);
      expect(await clean.db.prepare("SELECT item_key FROM shadow_items").first()).toEqual({ item_key: "https://example.com/archive/2026/018814.html" });
    } finally {
      await clean.dispose();
    }
  }, 60000);

  test("the status page says how many channels were read and how many stopped", async () => {
    const clean = await openLocalDatabase("shadow-status");
    try {
      const internet = new Internet();
      internet.answers.set(jobBank.url, { status: 200, body: jobBank.body });
      await runShadow({ db: clean.db, store: memoryStore(), channels: [feed], makeClient: () => internet.client(), hash: sha256Hex }, "2026-11-28T04:30:00Z");
      const page = await (await handleRequest(new Request("https://bci.jobs/status"), { assets: { fetch: () => Promise.resolve(new Response("x", { status: 404 })) }, db: clean.db, store: memoryStore(), mail: null })).text();
      expect(page).toContain("Academic channels read");
      expect(page).toContain("1 on 2026-11-28");
    } finally {
      await clean.dispose();
    }
  }, 60000);
});
