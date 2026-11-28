import { describe, expect, test } from "vitest";
import { clientClass, countryCode, pathKind, visitOf } from "../../src/core/visit.ts";

const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

describe("what kind of address a visit was to", () => {
  test("the pages and files the site serves are named, and anything else is not counted", () => {
    expect(pathKind("/")).toBe("home");
    expect(pathKind("/role/neural-engineer-acme/")).toBe("role");
    expect(pathKind("/role/neural-engineer-acme.json")).toBe("role-data");
    expect(pathKind("/role/neural-engineer-acme.md")).toBe("role-data");
    expect(pathKind("/roles.json")).toBe("role-list");
    expect(pathKind("/data/roles.json")).toBe("data-file");
    expect(pathKind("/llms.txt")).toBe("llms");
    expect(pathKind("/sitemap.xml")).toBe("sitemap");
    expect(pathKind("/robots.txt")).toBe("robots");
    expect(pathKind("/_astro/app.js")).toBeNull();
    expect(pathKind("/status")).toBeNull();
    expect(pathKind("/api/subscribe")).toBeNull();
  });
});

describe("what kind of visitor, and only the kind", () => {
  test("a browser, a named crawler, an unnamed crawler, a script and an unknown client are told apart", () => {
    expect(clientClass(CHROME)).toBe("browser");
    expect(clientClass("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe("crawler:googlebot");
    expect(clientClass("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)")).toBe("crawler:gptbot");
    expect(clientClass("Mozilla/5.0 (compatible; SomeNewBot/1.0)")).toBe("crawler:other");
    expect(clientClass("curl/8.7.1")).toBe("agent");
    expect(clientClass("python-requests/2.32")).toBe("agent");
    expect(clientClass("Go-http-client/2.0")).toBe("agent");
    expect(clientClass(null)).toBe("other");
    expect(clientClass("")).toBe("other");
  });

  test("the class never carries the browser string it came from", () => {
    for (const agent of [CHROME, "curl/8.7.1", "Mozilla/5.0 (compatible; Googlebot/2.1)", "Something/9.9 (unique-build-12345)"]) {
      expect(clientClass(agent)).not.toContain("12345");
      expect(clientClass(agent)).not.toContain("Macintosh");
      expect(clientClass(agent)).not.toContain("8.7.1");
    }
  });

  test("a country is its two letters or unknown, never anything else a header could say", () => {
    expect(countryCode("US")).toBe("US");
    expect(countryCode("us")).toBe("??");
    expect(countryCode("United States")).toBe("??");
    expect(countryCode(null)).toBe("??");
    expect(countryCode(undefined)).toBe("??");
  });
});

describe("which requests are counted", () => {
  test("a successful read of a counted address is; a post, an error and an uncounted address are not", () => {
    expect(visitOf("GET", "/", 200, CHROME, "DE")).toEqual({ kind: "home", country: "DE", client: "browser" });
    expect(visitOf("POST", "/", 200, CHROME, "DE")).toBeNull();
    expect(visitOf("GET", "/role/x/", 404, CHROME, "DE")).toBeNull();
    expect(visitOf("GET", "/role/x/", 410, CHROME, "DE")).toBeNull();
    expect(visitOf("GET", "/status", 200, CHROME, "DE")).toBeNull();
  });
});
