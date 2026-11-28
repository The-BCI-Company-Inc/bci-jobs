import { describe, expect, test } from "vitest";
import { similarRoles } from "../../src/core/pages.ts";
import { DrawnRoleError, refuseDrawn } from "../../src/core/production.ts";
import { NOT_STATED, type Role } from "../../src/core/role.ts";
import { loadRoles } from "../../src/data/source.ts";

function role(id: string, over: Partial<Role>): Role {
  return {
    id,
    slug: `role-${id}`,
    title: `Role ${id}`,
    employer: "Acme",
    lab: null,
    places: ["Austin, TX"],
    remote: false,
    fn: "Hardware & engineering",
    level: NOT_STATED,
    pay: null,
    modality: "EEG",
    modalityBasis: "title",
    listedOn: "2026-11-20",
    confirmedOpenAt: "2026-11-28T06:02:00Z",
    updatedAt: "2026-11-20T00:00:00Z",
    closedOn: null,
    foundAt: null,
    applyUrl: "https://example.com/jobs/x",
    description: [],
    drawn: false,
    kind: "company",
    position: null,
    deadline: null,
    ...over,
  };
}

const ids = (roles: readonly Role[]): string[] => roles.map((item) => item.id);

describe("more roles like this", () => {
  const here = role("here", { modality: "EEG", fn: "Research & science" });

  test("the three newest that share the role's modality", () => {
    const pool = [
      here,
      role("old", { modality: "EEG", listedOn: "2026-11-01" }),
      role("new", { modality: "EEG", listedOn: "2026-11-27" }),
      role("mid", { modality: "EEG", listedOn: "2026-11-15" }),
      role("mid2", { modality: "EEG", listedOn: "2026-11-16" }),
      role("other", { modality: "ECoG", fn: "Research & science", listedOn: "2026-11-28" }),
    ];
    expect(ids(similarRoles(here, pool, 3))).toEqual(["new", "mid2", "mid"]);
  });

  test("when too few share the modality, the newest sharing its function fill the rest", () => {
    const pool = [
      here,
      role("same-mod", { modality: "EEG", fn: "Operations & business", listedOn: "2026-11-01" }),
      role("fn-new", { modality: "ECoG", fn: "Research & science", listedOn: "2026-11-27" }),
      role("fn-old", { modality: "ECoG", fn: "Research & science", listedOn: "2026-11-10" }),
      role("neither", { modality: "ECoG", fn: "Operations & business", listedOn: "2026-11-28" }),
    ];
    expect(ids(similarRoles(here, pool, 3))).toEqual(["same-mod", "fn-new", "fn-old"]);
  });

  test("an unknown modality never counts as a shared one", () => {
    const unknown = role("u", { modality: NOT_STATED, fn: "Research & science" });
    const pool = [
      unknown,
      role("also-unknown", { modality: NOT_STATED, fn: "Operations & business", listedOn: "2026-11-28" }),
      role("same-fn", { modality: "EEG", fn: "Research & science", listedOn: "2026-11-02" }),
    ];
    expect(ids(similarRoles(unknown, pool, 3))).toEqual(["same-fn"]);
  });

  test("never the role itself and never a closed role", () => {
    const pool = [here, role("closed", { closedOn: "2026-11-24", listedOn: "2026-11-28" }), role("open", { listedOn: "2026-11-10" })];
    expect(ids(similarRoles(here, pool, 3))).toEqual(["open"]);
  });
});

describe("the production build refuses what is drawn", () => {
  test("a drawn role is refused, and the message names it", () => {
    expect(() => { refuseDrawn([role("a", { drawn: true })]); }).toThrow(DrawnRoleError);
    expect(() => { refuseDrawn([role("c", {}), role("b", { drawn: true })]); }).toThrow("b");
  });

  test("real roles pass", () => {
    expect(() => { refuseDrawn([role("c", {}), role("d", { description: [{ kind: "paragraph", text: "x" }] })]); }).not.toThrow();
  });

  test("loading the fixtures as production fails, anywhere else it works", () => {
    expect(() => loadRoles((name) => (name === "ENVIRONMENT" ? "production" : undefined), () => false)).toThrow("production build refuses");
    expect(loadRoles((name) => (name === "ENVIRONMENT" ? "preview" : undefined))).toHaveLength(64);
    expect(loadRoles(() => undefined)).toHaveLength(64);
  });
});
