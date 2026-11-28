import { describe, expect, test } from "vitest";
import { countriesOf, parsePlaces } from "../../src/core/places.ts";

describe("a country is read from a place only when the place or a known city says it", () => {
  test.each([
    ["Austin, TX", ["United States"]],
    ["South San Francisco, California, United States", ["United States"]],
    ["Austin, Texas, United States; South San Francisco, California, United States", ["United States"]],
    ["319 N Bernardo Ave, Mountain View, CA 94043", ["United States"]],
    ["Boston MA", ["United States"]],
    ["Cambridge, MA - Hybrid", ["United States"]],
    ["Zurich, Switzerland", ["Switzerland"]],
    ["Elst (NL)", ["Netherlands"]],
    ["London, UK", ["United Kingdom"]],
    ["Macquarie Park, New South Wales", ["Australia"]],
    ["United States - Remote", ["United States"]],
    ["Remote Romania", ["Romania"]],
    ["Barcelona", ["Spain"]],
  ])("%s", (place, countries) => {
    expect(countriesOf(place)).toEqual(countries);
  });

  test.each(["Remote", "REMOTE", "Midwest", "Cincinnati, Dayton, Northern KY", "Central, IL, WI, MI, IN", "Albuquerque, NM, KS, CO", "Springfield, Or", "Austin - ATX1"])("%s stays unknown", (place) => {
    expect(countriesOf(place)).toEqual([]);
  });

  test("the city and region are kept when the place gives them, and a street or a postal code never becomes the city", () => {
    expect(parsePlaces("2445 Faber Pl, Ste 101, Palo Alto, CA 94303")).toEqual([{ kind: "address", address: { locality: "Palo Alto", region: "CA", country: { name: "United States", code: "US" } } }]);
    expect(parsePlaces("Minnetonka, Minnesota")).toEqual([{ kind: "address", address: { locality: "Minnetonka", region: "MN", country: { name: "United States", code: "US" } } }]);
  });

  test("a remote place is told apart from a place, and a hybrid one is a place", () => {
    expect(parsePlaces("Remote (US-Based)")).toEqual([{ kind: "remote", country: { name: "United States", code: "US" } }]);
    expect(parsePlaces("REMOTE")).toEqual([{ kind: "remote", country: null }]);
    expect(parsePlaces("Cambridge, MA - Hybrid")[0]?.kind).toBe("address");
  });
});
