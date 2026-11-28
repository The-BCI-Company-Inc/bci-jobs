import { type Vendor } from "../../src/core/catalogue.ts";

export interface Posting {
  readonly sourceId: string;
  readonly title: string;
  readonly place: string;
  readonly remote: boolean;
  readonly postedOn: string | null;
  readonly changeStamp: string | null;
  readonly applyUrl: string;
  readonly descriptionHtml: string | null;
  readonly pay: string | null;
  readonly employer: string | null;
  readonly deadline: string | null;
}

export interface Detail {
  readonly descriptionHtml: string | null;
  readonly postedOn: string | null;
  readonly pay: string | null;
  readonly title?: string | null;
  readonly employer?: string | null;
  readonly place?: string | null;
  readonly deadline?: string | null;
}

export interface Adapter {
  readonly vendor: Vendor;
  listUrl(token: string): string;
  parseList(body: string, token: string): readonly Posting[];
  detailUrl(token: string, posting: Posting): string | null;
  parseDetail(body: string): Detail | null;
  listBodies?(token: string): readonly string[];
  readonly detailRequired?: boolean;
  readonly maxDetails?: number;
}
