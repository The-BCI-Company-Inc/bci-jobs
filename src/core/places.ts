import { NOT_STATED, type ListedRole } from "./role.ts";

export interface Country {
  readonly name: string;
  readonly code: string;
}

export interface PlaceAddress {
  readonly locality: string | null;
  readonly region: string | null;
  readonly country: Country;
}

export type ParsedPlace =
  | { readonly kind: "address"; readonly address: PlaceAddress }
  | { readonly kind: "remote"; readonly country: Country | null }
  | { readonly kind: "unknown" };

const UNITED_STATES: Country = { name: "United States", code: "US" };
const UNITED_KINGDOM: Country = { name: "United Kingdom", code: "GB" };

const COUNTRY_LIST: readonly Country[] = [
  UNITED_STATES,
  UNITED_KINGDOM,
  { name: "Germany", code: "DE" },
  { name: "Switzerland", code: "CH" },
  { name: "Spain", code: "ES" },
  { name: "Netherlands", code: "NL" },
  { name: "Canada", code: "CA" },
  { name: "Israel", code: "IL" },
  { name: "Japan", code: "JP" },
  { name: "China", code: "CN" },
  { name: "Australia", code: "AU" },
  { name: "Italy", code: "IT" },
  { name: "Finland", code: "FI" },
  { name: "Sweden", code: "SE" },
  { name: "Denmark", code: "DK" },
  { name: "France", code: "FR" },
  { name: "Ireland", code: "IE" },
  { name: "Austria", code: "AT" },
  { name: "Belgium", code: "BE" },
  { name: "Singapore", code: "SG" },
  { name: "Romania", code: "RO" },
];

const COUNTRY_ALIASES: ReadonlyMap<string, Country> = new Map([
  ...COUNTRY_LIST.map((country) => [country.name.toLowerCase(), country] as const),
  ["usa", UNITED_STATES],
  ["us", UNITED_STATES],
  ["u.s.", UNITED_STATES],
  ["united states of america", UNITED_STATES],
  ["uk", UNITED_KINGDOM],
  ["u.k.", UNITED_KINGDOM],
  ["england", UNITED_KINGDOM],
  ["deutschland", { name: "Germany", code: "DE" }],
]);

const COUNTRY_BY_CODE: ReadonlyMap<string, Country> = new Map([...COUNTRY_LIST.map((country) => [country.code, country] as const), ["UK", UNITED_KINGDOM]]);

const US_STATES: ReadonlyMap<string, string> = new Map([
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"],
  ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"],
  ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"], ["MO", "Missouri"],
  ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"],
  ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"],
  ["WY", "Wyoming"], ["DC", "District of Columbia"],
]);

const US_STATE_BY_NAME: ReadonlyMap<string, string> = new Map([...US_STATES].map(([code, name]) => [name.toLowerCase(), code] as const));

const AUSTRALIAN_STATES: readonly string[] = ["new south wales", "victoria", "queensland", "western australia", "south australia", "tasmania"];

interface KnownPlace {
  readonly locality: string | null;
  readonly region: string | null;
  readonly country: Country;
}

const GERMANY: Country = { name: "Germany", code: "DE" };

const KNOWN_PLACES: ReadonlyMap<string, KnownPlace> = new Map([
  ["san francisco", { locality: "San Francisco", region: "CA", country: UNITED_STATES }],
  ["sf bay area", { locality: null, region: "CA", country: UNITED_STATES }],
  ["alameda hq", { locality: "Alameda", region: "CA", country: UNITED_STATES }],
  ["sacramento", { locality: "Sacramento", region: "CA", country: UNITED_STATES }],
  ["san jose", { locality: "San Jose", region: "CA", country: UNITED_STATES }],
  ["new york", { locality: "New York", region: "NY", country: UNITED_STATES }],
  ["new york city", { locality: "New York", region: "NY", country: UNITED_STATES }],
  ["queens", { locality: "Queens", region: "NY", country: UNITED_STATES }],
  ["long island", { locality: null, region: "NY", country: UNITED_STATES }],
  ["barcelona", { locality: "Barcelona", region: null, country: { name: "Spain", code: "ES" } }],
  ["zürich", { locality: "Zürich", region: null, country: { name: "Switzerland", code: "CH" } }],
  ["gräfelfing/munich", { locality: "Munich", region: null, country: GERMANY }],
  ["gilching", { locality: "Gilching", region: null, country: GERMANY }],
  ["berlin", { locality: "Berlin", region: null, country: GERMANY }],
]);

const REMOTE_WORDS = /\b(remote|hybrid|based|work from home|anywhere)\b/gi;
const POSTAL_CODE = /\s+\d{4,5}(?:-\d{4})?$/;
const HYBRID_SUFFIX = /\s*(?:[-–]\s*hybrid|\(hybrid\))$/i;
const PAREN_COUNTRY = /^(.+?)\s*\(([A-Z]{2})\)$/;
const CITY_THEN_STATE = /^(.+?)\s+([A-Z]{2})$/;
const STATE_ABBREVIATION = /^[A-Z]{2}$/;

function address(locality: string | null, region: string | null, country: Country): ParsedPlace {
  return { kind: "address", address: { locality, region, country } };
}

function parseOnePlace(raw: string): ParsedPlace {
  const text = raw.replace(/\s+/g, " ").trim();
  if (text === "") {
    return { kind: "unknown" };
  }
  if (/\bremote\b/i.test(text)) {
    const rest = text.replace(REMOTE_WORDS, " ").replace(/[()\-–,]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    return { kind: "remote", country: rest === "" ? null : (COUNTRY_ALIASES.get(rest) ?? null) };
  }
  const place = text.replace(HYBRID_SUFFIX, "").replace(/\s+(?:United States|USA)$/i, ", United States");
  const known = KNOWN_PLACES.get(place.toLowerCase());
  if (known !== undefined) {
    return address(known.locality, known.region, known.country);
  }
  const inParentheses = PAREN_COUNTRY.exec(place);
  const parenthesised = inParentheses?.[2] === undefined ? undefined : COUNTRY_BY_CODE.get(inParentheses[2]);
  if (inParentheses?.[1] !== undefined && parenthesised !== undefined) {
    return address(inParentheses[1].trim(), null, parenthesised);
  }
  const parts = place.split(",").map((part) => part.trim().replace(POSTAL_CODE, "")).filter((part) => part !== "");
  const last = parts.at(-1) ?? "";
  const named = COUNTRY_ALIASES.get(last.toLowerCase());
  if (named !== undefined) {
    return parseWithCountry(parts.slice(0, -1), named);
  }
  if (STATE_ABBREVIATION.test(last) && US_STATES.has(last) && parts.length > 1) {
    return parseWithCountry(parts, UNITED_STATES);
  }
  const stateName = US_STATE_BY_NAME.get(last.toLowerCase());
  if (stateName !== undefined) {
    return parseWithCountry(parts, UNITED_STATES);
  }
  const cityAndState = CITY_THEN_STATE.exec(place);
  if (parts.length === 1 && cityAndState?.[2] !== undefined && US_STATES.has(cityAndState[2])) {
    return address(cityAndState[1] ?? null, cityAndState[2], UNITED_STATES);
  }
  if (parts.length === 2 && AUSTRALIAN_STATES.includes(last.toLowerCase())) {
    return address(parts[0] ?? null, last, { name: "Australia", code: "AU" });
  }
  return { kind: "unknown" };
}

function isAddressFragment(part: string): boolean {
  return part !== "" && !/\d/.test(part) && !STATE_ABBREVIATION.test(part);
}

function parseWithCountry(parts: readonly string[], country: Country): ParsedPlace {
  if (country !== UNITED_STATES) {
    const city = parts.at(-1);
    return address(city !== undefined && isAddressFragment(city) ? city : null, null, country);
  }
  const last = parts.at(-1) ?? "";
  const region = US_STATES.has(last) ? last : (US_STATE_BY_NAME.get(last.toLowerCase()) ?? null);
  if (region === null) {
    const city = parts.at(-1);
    return parts.length === 0 ? address(null, null, country) : city !== undefined && isAddressFragment(city) ? address(city, null, country) : { kind: "unknown" };
  }
  const before = parts.slice(0, -1);
  const city = before.at(-1);
  if (city === undefined) {
    return address(null, region, country);
  }
  return isAddressFragment(city) ? address(city, region, country) : { kind: "unknown" };
}

export function parsePlaces(place: string): readonly ParsedPlace[] {
  return place.split(";").map(parseOnePlace);
}

export function countriesOf(place: string): string[] {
  const names: string[] = [];
  for (const parsed of parsePlaces(place)) {
    const country = parsed.kind === "address" ? parsed.address.country : parsed.kind === "remote" ? parsed.country : null;
    if (country !== null && !names.includes(country.name)) {
      names.push(country.name);
    }
  }
  return names;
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
    if (place !== "United States") {
      keys.push(`p:${place}`);
    }
    for (const country of countriesOf(place)) {
      if (!keys.includes(`c:${country}`)) {
        keys.push(`c:${country}`);
      }
    }
  }
  if (role.remote) {
    keys.push("r:Remote");
  }
  return keys;
}
