import { NOT_STATED, type ListedRole } from "./role.ts";

const KNOWN_COUNTRIES: Readonly<Record<string, string>> = {
  "Alameda HQ": "United States",
  "San Francisco": "United States",
  Barcelona: "Spain",
  "United States": "United States",
  Zürich: "Switzerland",
};

export function countryOf(place: string): string {
  const known = KNOWN_COUNTRIES[place];
  if (known !== undefined) {
    return known;
  }
  return /, [A-Z]{2}$/.test(place) ? "United States" : "";
}

export function placeText(role: ListedRole): string {
  const count = role.places.length;
  const first = role.places[0];
  if (first === undefined) {
    return role.remote ? "Remote" : NOT_STATED;
  }
  if (count === 1) {
    return first + (role.remote ? " · remote" : "");
  }
  if (count <= 3) {
    return `${first} +${count - 1}`;
  }
  return `${count} locations`;
}

export function placeKeys(role: ListedRole): string[] {
  const keys: string[] = [];
  for (const place of role.places) {
    const country = countryOf(place);
    if (place !== "United States") {
      keys.push(`p:${place}`);
    }
    if (country !== "" && !keys.includes(`c:${country}`)) {
      keys.push(`c:${country}`);
    }
  }
  if (role.remote) {
    keys.push("r:Remote");
  }
  return keys;
}
