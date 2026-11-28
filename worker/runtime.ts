import { type Clock, PoliteClient, type TransportResponse } from "./conduct.ts";
import { type Poster } from "./deploy-hook.ts";

export const workerClock: Clock = {
  now: () => Date.now(),
  sleep: (milliseconds) =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, milliseconds);
    }),
};

export function makeClient(documentedApiHosts: ReadonlySet<string>): PoliteClient {
  return new PoliteClient(workerClock, async (url, headers): Promise<TransportResponse> => {
    const response = await fetch(url, { headers, redirect: "follow" });
    return { status: response.status, header: (name) => response.headers.get(name), text: () => response.text() };
  }, undefined, documentedApiHosts);
}

export const postRequest: Poster = async (url, body) => {
  const response = await fetch(url, { method: "POST", body, headers: body === null ? {} : { "content-type": "application/json; charset=utf-8" } });
  return { status: response.status, text: () => response.text() };
};
