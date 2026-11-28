import { type Vendor } from "../../src/core/catalogue.ts";
import { ashby } from "./ashby.ts";
import { bamboohr } from "./bamboohr.ts";
import { breezy } from "./breezy.ts";
import { greenhouse } from "./greenhouse.ts";
import { jobbank } from "./jobbank.ts";
import { jsonld } from "./jsonld.ts";
import { lever } from "./lever.ts";
import { personio } from "./personio.ts";
import { type Adapter } from "./types.ts";
import { workday } from "./workday.ts";
import { ucrecruit } from "./ucrecruit.ts";
import { workable } from "./workable.ts";

const ADAPTERS: readonly Adapter[] = [greenhouse, lever, personio, bamboohr, workable, breezy, ashby, jobbank, ucrecruit, jsonld, workday];

export function adapterFor(vendor: Vendor): Adapter | undefined {
  return ADAPTERS.find((adapter) => adapter.vendor === vendor);
}
