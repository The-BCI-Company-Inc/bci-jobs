import { absoluteUrl } from "../src/core/address.ts";
import { digestHtml, digestRoles, digestSubject, digestText } from "../src/core/digest.ts";
import { textField, textOrNullField } from "../src/core/door.ts";
import { type MailScope } from "../src/core/mail.ts";
import { rowList, type Database } from "./database.ts";
import { recordEvent } from "./events.ts";
import { type EmailSender, SENDER } from "./outgoing.ts";
import { readAllRoles } from "./store.ts";
import { UNSUBSCRIBE_PATH, unsubscribeToken } from "./subscribe.ts";

export interface DigestContext {
  readonly db: Database;
  readonly sender: EmailSender;
  readonly secret: string;
  readonly enabled: boolean;
  readonly postalAddress: string;
  readonly now: string;
}

export interface DigestRun {
  readonly sent: number;
  readonly skipped: number;
  readonly failed: number;
  readonly disabled: boolean;
  readonly refusal: string | null;
}

function scopeOf(value: string): MailScope {
  return value === "search" ? "search" : "all";
}

export const MISSING_ADDRESS = "The weekly email is not sent: no postal address is configured (POSTAL_ADDRESS in wrangler.jsonc), and a commercial email must carry one.";

export async function sendDigests(ctx: DigestContext): Promise<DigestRun> {
  if (!ctx.enabled) {
    await recordEvent(ctx.db, { at: ctx.now, kind: "digest.disabled", roleId: null, detail: {} });
    return { sent: 0, skipped: 0, failed: 0, disabled: true, refusal: null };
  }
  if (ctx.postalAddress.trim() === "") {
    await recordEvent(ctx.db, { at: ctx.now, kind: "digest.refused", roleId: null, detail: { reason: MISSING_ADDRESS } });
    return { sent: 0, skipped: 0, failed: 0, disabled: true, refusal: MISSING_ADDRESS };
  }
  const today = ctx.now.slice(0, 10);
  const roles = (await readAllRoles(ctx.db)).map((stored) => stored.role);
  const rows = await ctx.db.prepare("SELECT id, email, scope, query, last_digest_on FROM subscribers ORDER BY id").all();
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const row of rowList(rows, "subscribers")) {
    const id = textField(row, "id", "subscribers");
    if (textOrNullField(row, "last_digest_on", "subscribers") === today) {
      skipped += 1;
      continue;
    }
    const scope = scopeOf(textField(row, "scope", "subscribers"));
    const query = typeof row["query"] === "string" ? row["query"] : "";
    const digest = digestRoles(roles, scope, query, today);
    if (digest.total === 0) {
      skipped += 1;
      await ctx.db.prepare("UPDATE subscribers SET last_digest_on = ? WHERE id = ?").bind(today, id).run();
      continue;
    }
    const link = absoluteUrl(`${UNSUBSCRIBE_PATH}?t=${await unsubscribeToken(ctx.secret, id)}`);
    try {
      await ctx.sender.send({
        to: textField(row, "email", "subscribers"),
        from: SENDER,
        subject: digestSubject(digest.total, today),
        html: digestHtml(digest, scope, query, link, ctx.postalAddress),
        text: digestText(digest, scope, query, link, ctx.postalAddress),
        headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      });
      await ctx.db.prepare("UPDATE subscribers SET last_digest_on = ? WHERE id = ?").bind(today, id).run();
      sent += 1;
    } catch (error) {
      failed += 1;
      const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "unknown";
      await recordEvent(ctx.db, { at: ctx.now, kind: "digest.failed", roleId: null, detail: { subscriber: id, code } });
    }
  }
  await recordEvent(ctx.db, { at: ctx.now, kind: "digest.finished", roleId: null, detail: { sent, skipped, failed } });
  return { sent, skipped, failed, disabled: false, refusal: null };
}
