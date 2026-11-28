import { describe, expect, test } from "vitest";
import { wwwRedirect } from "../../worker/www-redirect.ts";

describe("www.bci.jobs", () => {
  test("every path and query moves permanently to the same place on bci.jobs", () => {
    const response = wwwRedirect(new Request("https://www.bci.jobs/role/some-role/?a=1"));
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe("https://bci.jobs/role/some-role/?a=1");
    expect(wwwRedirect(new Request("https://www.bci.jobs/")).headers.get("location")).toBe("https://bci.jobs/");
  });

  test("any other host is refused, never redirected, so the redirect cannot be pointed elsewhere", () => {
    expect(wwwRedirect(new Request("https://example.com/x")).status).toBe(404);
    expect(wwwRedirect(new Request("https://bci.jobs/x")).headers.get("location")).toBeNull();
  });
});
