import { type MailScope } from "../core/mail.ts";

export interface SubscribeRequest {
  readonly email: string;
  readonly scope: MailScope;
  readonly searchQuery: string;
}

export interface SubscribeResult {
  readonly accepted: boolean;
}

export type Subscribe = (request: SubscribeRequest) => Promise<SubscribeResult>;

export const subscribeMode: "local" | "live" = "local";

export const subscribe: Subscribe = () => Promise.resolve({ accepted: true });
