import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { canonicalQuery, digestHtml, digestRoles, digestSubject, digestText, MAX_DIGEST_ROLES } from "../../src/core/digest.ts";
import { NOT_STATED, type Role } from "../../src/core/role.ts";
import { type Database } from "../../worker/database.ts";
import { listEvents } from "../../worker/events.ts";
import { sendDigests } from "../../worker/digest.ts";
import { type EmailSender, type OutgoingEmail } from "../../worker/outgoing.ts";
import { verifyToken } from "../../worker/tokens.ts";
import { openLocalDatabase, type LocalDatabase } from "../../workshop/local-database.ts";

const TODAY = "2026-11-30";
const SECRET = "test-secret";

function role(id: string, over: Partial<Role> = {}): Role {
  return {
    id,
    slug: `role-${id}`,
    title: `Role ${id}`,
    employer: "Acme",
    lab: null,
    places: ["Austin, TX"],
    remote: false,
    fn: "Hardware & engineering",
    level: NOT_STATED,
    pay: null,
    modality: "EEG",
    modalityBasis: "title",
    listedOn: "2026-11-28",
    confirmedOpenAt: "2026-11-30T06:00:00Z",
    updatedAt: "2026-11-28T00:00:00Z",
    closedOn: null,
    foundAt: null,
    applyUrl: "https://example.com/apply",
    description: [],
    drawn: false,
    kind: "company",
    position: null,
    deadline: null,
    ...over,
  };
}

describe("what goes in a weekly email", () => {
  test("open roles listed in the last seven days, newest first, and never a closed one", () => {
    const roles = [role("a", { listedOn: "2026-11-23" }), role("b", { listedOn: "2026-11-22" }), role("c", { listedOn: "2026-11-29" }), role("d", { listedOn: "2026-11-29", closedOn: "2026-11-30" })];
    const digest = digestRoles(roles, "all", "", TODAY);
    expect(digest.shown.map((item) => item.id)).toEqual(["c", "a"]);
    expect(digest.total).toBe(2);
  });

  test("a search scope keeps only the roles that search finds", () => {
    const roles = [role("a", { fn: "Research & science" }), role("b", { fn: "Hardware & engineering" })];
    const digest = digestRoles(roles, "search", "?f=fn%3AResearch%20%26%20science", TODAY);
    expect(digest.shown.map((item) => item.id)).toEqual(["a"]);
    expect(digestRoles(roles, "all", "?f=fn%3AResearch%20%26%20science", TODAY).total).toBe(2);
  });

  test("more than the cap shows the cap and says how many there are", () => {
    const roles = Array.from({ length: MAX_DIGEST_ROLES + 5 }, (_, index) => role(String(index).padStart(3, "0")));
    const digest = digestRoles(roles, "all", "", TODAY);
    expect(digest.shown).toHaveLength(MAX_DIGEST_ROLES);
    expect(digest.total).toBe(MAX_DIGEST_ROLES + 5);
    expect(digestText(digest, "all", "", "https://example.com/u", "1 Example Street")).toContain("And 5 more");
  });

  test("the subject counts the roles", () => {
    expect(digestSubject(1, TODAY)).toContain("1 new role ");
    expect(digestSubject(3, TODAY)).toContain("3 new roles ");
  });

  test("titles are escaped, roles link to this site, and the unsubscribe link is in both bodies", () => {
    const digest = digestRoles([role("x", { title: "<script>alert(1)</script> Engineer" })], "all", "", TODAY);
    const html = digestHtml(digest, "all", "", "https://example.com/u?t=1", "1 Example Street");
    expect(html).not.toContain("<script>");
    expect(html).toContain("https://bci.jobs/role/role-x/");
    expect(html).not.toContain("https://example.com/apply");
    expect(html).toContain("https://example.com/u?t=1");
    expect(digestText(digest, "all", "", "https://example.com/u?t=1", "1 Example Street")).toContain("https://example.com/u?t=1");
  });

  test("a saved search is cut to a plain search address: no page, no sort, a length cap", () => {
    expect(canonicalQuery("?q=eeg&page=3&sort=old")).toBe("?q=eeg");
    expect(canonicalQuery(`?q=${"a".repeat(1000)}`).length).toBeLessThan(400);
  });
});

let local: LocalDatabase;
let db: Database;

beforeAll(async () => {
  local = await openLocalDatabase("digest");
  db = local.db;
}, 60000);

afterAll(async () => {
  await local.dispose();
});

function capture(failFor: string[] = []): { sender: EmailSender; sent: OutgoingEmail[] } {
  const sent: OutgoingEmail[] = [];
  return {
    sent,
    sender: {
      send: (message) => {
        if (failFor.includes(message.to)) {
          return Promise.reject(Object.assign(new Error("not allowed"), { code: "E_RECIPIENT_NOT_ALLOWED" }));
        }
        sent.push(message);
        return Promise.resolve({ messageId: "m" });
      },
    },
  };
}

async function addSubscriber(id: string, email: string, scope: string, query: string): Promise<void> {
  await db.prepare("INSERT INTO subscribers (id, email, scope, query, confirmed_at) VALUES (?, ?, ?, ?, '2026-11-01T00:00:00Z')").bind(id, email, scope, query).run();
}

async function addRole(id: string, over: Partial<Role> = {}): Promise<void> {
  const value = role(id, over);
  await db
    .prepare("INSERT INTO roles (id, organisation_id, slug, listed_on, closed_on, confirmed_open_at, updated_at, record) VALUES (?, 'acme', ?, ?, ?, ?, ?, ?)")
    .bind(value.id, value.slug, value.listedOn, value.closedOn, value.confirmedOpenAt, value.updatedAt, JSON.stringify(value))
    .run();
}

describe("the weekly job", () => {
  test("nothing is sent while the switch is off, and the run is noted", async () => {
    await addSubscriber("s1", "one@example.com", "all", "");
    await addRole("r1");
    const { sender, sent } = capture();
    const run = await sendDigests({ db, sender, secret: SECRET, enabled: false, postalAddress: "", now: "2026-11-30T15:00:00Z" });
    expect(run.disabled).toBe(true);
    expect(sent).toEqual([]);
    expect((await listEvents(db, 20)).some((event) => event.kind === "digest.disabled")).toBe(true);
  });

  test("switched on with no postal address, the send refuses and says which address is missing", async () => {
    const { sender, sent } = capture();
    for (const missing of ["", "   "]) {
      const run = await sendDigests({ db, sender, secret: SECRET, enabled: true, postalAddress: missing, now: "2026-11-30T15:00:00Z" });
      expect(run).toMatchObject({ sent: 0, disabled: true });
      expect(run.refusal).toContain("POSTAL_ADDRESS");
    }
    expect(sent).toEqual([]);
    expect((await listEvents(db, 20)).some((event) => event.kind === "digest.refused")).toBe(true);
  });

  test("the postal address is on the email, in the text and in the page", () => {
    const digest = digestRoles([role("a", { listedOn: "2026-11-27" })], "all", "", "2026-11-30");
    expect(digestText(digest, "all", "", "https://example.com/u", "1 Example Street")).toContain("1 Example Street");
    expect(digestHtml(digest, "all", "", "https://example.com/u", "1 Example Street")).toContain("1 Example Street");
  });

  test("each subscriber gets one email from the weekly address, with one-click unsubscribe headers and a link that works", async () => {
    await addSubscriber("s2", "two@example.com", "search", "?f=fn%3AResearch%20%26%20science");
    const { sender, sent } = capture();
    const run = await sendDigests({ db, sender, secret: SECRET, enabled: true, postalAddress: "1 Example Street, Example City", now: "2026-11-30T15:00:00Z" });
    expect(run).toMatchObject({ sent: 1, skipped: 1, failed: 0 });
    expect(sent.map((message) => message.to)).toEqual(["one@example.com"]);
    const message = sent[0];
    expect(message?.from.email).toBe("weekly@bci.jobs");
    expect(message?.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const link = /<(https:\/\/[^>]+)>/.exec(message?.headers?.["List-Unsubscribe"] ?? "")?.[1] ?? "";
    const token = new URL(link).searchParams.get("t") ?? "";
    expect((await verifyToken(SECRET, token, Date.parse("2026-11-30T15:00:00Z")))?.["i"]).toBe("s1");
    expect(message?.html).toContain(link);
  });

  test("a second run the same day sends nothing again", async () => {
    const { sender, sent } = capture();
    const run = await sendDigests({ db, sender, secret: SECRET, enabled: true, postalAddress: "1 Example Street, Example City", now: "2026-11-30T15:05:00Z" });
    expect(run.sent).toBe(0);
    expect(sent).toEqual([]);
  });

  test("a refused recipient is recorded with its reason and the others are still sent", async () => {
    await addRole("r2", { listedOn: "2026-12-05" });
    await addSubscriber("s3", "three@example.com", "all", "");
    await addSubscriber("s4", "four@example.com", "all", "");
    const { sender, sent } = capture(["three@example.com"]);
    const run = await sendDigests({ db, sender, secret: SECRET, enabled: true, postalAddress: "1 Example Street, Example City", now: "2026-12-07T15:00:00Z" });
    expect(run).toMatchObject({ sent: 2, failed: 1 });
    expect(sent.map((message) => message.to)).toContain("four@example.com");
    const failure = (await listEvents(db, 50)).find((event) => event.kind === "digest.failed");
    expect(failure?.detail).toEqual({ subscriber: "s3", code: "E_RECIPIENT_NOT_ALLOWED" });
    expect(JSON.stringify(failure)).not.toContain("three@example.com");
  });

  test("a week with no new roles sends nothing and is marked done", async () => {
    const { sender, sent } = capture();
    const run = await sendDigests({ db, sender, secret: SECRET, enabled: true, postalAddress: "1 Example Street, Example City", now: "2027-01-15T15:00:00Z" });
    expect(run.sent).toBe(0);
    expect(sent).toEqual([]);
  });
});
