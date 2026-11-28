import { type MailScope } from "../core/mail.ts";

export interface SubscribeRequest {
  readonly email: string;
  readonly scope: MailScope;
  readonly searchQuery: string;
}

export interface SubscribeResult {
  readonly accepted: boolean;
  readonly local: boolean;
}

export type Subscribe = (request: SubscribeRequest) => Promise<SubscribeResult>;

export const subscribe: Subscribe = async (request) => {
  try {
    const response = await fetch("/api/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
    return response.status === 404 ? { accepted: true, local: true } : { accepted: response.ok, local: false };
  } catch {
    return { accepted: false, local: false };
  }
};
