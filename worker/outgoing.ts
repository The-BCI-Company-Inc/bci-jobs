export interface OutgoingEmail {
  readonly to: string;
  readonly from: { readonly email: string; readonly name: string };
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface EmailSender {
  send(message: OutgoingEmail): Promise<unknown>;
}

export interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export const SENDER = { email: "weekly@bci.jobs", name: "BCI.JOBS weekly" } as const;

export function isEmailSender(value: unknown): value is EmailSender {
  return typeof value === "object" && value !== null && "send" in value && typeof value.send === "function";
}

export function isLimiter(value: unknown): value is Limiter {
  return typeof value === "object" && value !== null && "limit" in value && typeof value.limit === "function";
}
