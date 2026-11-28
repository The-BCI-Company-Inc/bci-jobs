import { asFields, textOrNullField } from "../src/core/door.ts";
import { type NewEvent } from "./events.ts";

export type Poster = (url: string, body: string | null) => Promise<{ readonly status: number; text(): Promise<string> }>;

export async function requestBuild(hookUrl: string, post: Poster, now: string, key: string): Promise<NewEvent> {
  try {
    const response = await post(hookUrl, null);
    const text = await response.text();
    if (response.status < 200 || response.status >= 300) {
      return { at: now, kind: "build.request-failed", roleId: null, detail: { status: response.status, key } };
    }
    const result = asFields(JSON.parse(text), "deploy hook answer");
    const found = result["result"] === undefined ? null : asFields(result["result"], "deploy hook answer.result");
    return { at: now, kind: "build.requested", roleId: null, detail: { build: found === null ? null : textOrNullField(found, "build_uuid", "deploy hook answer.result"), key } };
  } catch (error) {
    return { at: now, kind: "build.request-failed", roleId: null, detail: { reason: error instanceof Error ? error.message.slice(0, 200) : "unknown", key } };
  }
}
