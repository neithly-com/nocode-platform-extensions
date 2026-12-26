import assert from "node:assert/strict";
import { test } from "node:test";

import type { Subject } from "./decide.ts";
import type { NamedRules } from "./rules.ts";
import type { ScopeFilter } from "./scope.ts";
import "../../../scripts/provider-stubs.ts";

const { PermissionRefused } = await import("./errors.ts");
const { createNamedPermissions } = await import("./service.ts");

console.warn = () => {};


const rules: NamedRules = {
  version: 1,
  permissions: [
    { id: "p1", name: "orders.cancel", table: "orders" },
    { id: "p2", name: "invoices.export" },
  ],
  roles: { r_manager: { p1: "own", p2: "all" } },
  profiles: { pf_courier: { p1: "group" } },
};
const subjects: Record<string, Subject> = {
  ada: { role: { id: "r_manager", bypass: false }, profileIds: [] },
  bob: { role: { id: "r_user", bypass: false }, profileIds: ["pf_courier"] },
  root: { role: { id: "r_admin", bypass: true }, profileIds: [] },
  nobody: { role: null, profileIds: [] },
};
const asked: { table: string; id: string; filter: ScopeFilter }[] = [];
const rows = new Set(["orders:o1:ada", "orders:o2:grp-1"]);

function make(withScope = true) {
  asked.length = 0;
  return createNamedPermissions({
    rules: () => rules,
    subjectOf: async (id) => subjects[id] ?? subjects.nobody!,
    scope: withScope
      ? {
          filterFor: ({ userId, scope }) =>
            scope === "own"
              ? { kind: "own", column: "owner_id", userId }
              : { kind: "group", column: "team_id", groups: ["grp-1"] },
        }
      : undefined,
    rowInScope: async (table, id, filter) => {
      asked.push({ table, id, filter });
      const leaves = filter.kind === "any" ? filter.of : [filter];
      return leaves.some(
        (leaf) =>
          (leaf.kind === "own" && rows.has(`${table}:${id}:${leaf.userId}`)) ||
          (leaf.kind === "group" && leaf.groups.some((g) => rows.has(`${table}:${id}:${g}`))),
      );
    },
  });
}

test("can: a permission with no limit needs no row", async () => {
  const { can } = make();
  assert.equal(await can("invoices.export", "ada"), true);
  assert.equal(await can("invoices.export", { id: "bob" }), false);
  assert.equal(await can("orders.cancel", "nobody"), false);
});

test("can: an unknown permission refuses everyone, even Admin", async () => {
  const { can } = make();
  assert.equal(await can("orders.destroy", "ada"), false);
  assert.equal(await can("orders.destroy", "root"), false);
});

test("can with a row asks one query by key and answers from the scope", async () => {
  const { can } = make();
  assert.equal(await can("orders.cancel", "ada", { id: "o1" }), true);
  assert.equal(await can("orders.cancel", "ada", { id: "o2" }), false);
  assert.equal(asked.length, 2);
  assert.deepEqual(asked[0], {
    table: "orders",
    id: "o1",
    filter: { kind: "own", column: "owner_id", userId: "ada" },
  });
});

test("Admin passes without a row query", async () => {
  const { can } = make();
  assert.equal(await can("orders.cancel", "root", { id: "o9" }), true);
  assert.equal(asked.length, 0);
});

test("a profile's group scope reaches the rows of the group", async () => {
  const { can } = make();
  assert.equal(await can("orders.cancel", "bob", { id: "o2" }), true);
  assert.equal(await can("orders.cancel", "bob", { id: "o1" }), false);
});

test("without Scope a scoped grant refuses, and no row query is made", async () => {
  const { can } = make(false);
  assert.equal(await can("orders.cancel", "ada", { id: "o1" }), false);
  assert.equal(asked.length, 0);
});

test("assertCan: 403 without the permission, 404 for a row out of reach, nothing when allowed", async () => {
  const { assertCan } = make();
  await assert.rejects(assertCan("orders.cancel", "nobody"), (e) => e instanceof PermissionRefused && e.status === 403);
  await assert.rejects(
    assertCan("orders.cancel", "ada", { id: "o2" }),
    (e) => e instanceof PermissionRefused && e.status === 404,
  );
  await assertCan("orders.cancel", "ada", { id: "o1" });
  await assert.rejects(assertCan("orders.destroy", "root"), (e) => e instanceof PermissionRefused && e.status === 403);
});

test("scopeFor gives the filter of the permission, none when refused", async () => {
  const { scopeFor } = make();
  assert.deepEqual(await scopeFor("orders.cancel", "ada"), { kind: "own", column: "owner_id", userId: "ada" });
  assert.deepEqual(await scopeFor("orders.cancel", "root"), { kind: "all" });
  assert.deepEqual(await scopeFor("orders.cancel", "nobody"), { kind: "none" });
  assert.deepEqual(await scopeFor("orders.cancel", "bob"), { kind: "group", column: "team_id", groups: ["grp-1"] });
});

test("a Scope that cannot say closes", async () => {
  const { scopeFor, can } = createNamedPermissions({
    rules: () => rules,
    subjectOf: async () => subjects.ada!,
    scope: { filterFor: () => null },
    rowInScope: async () => true,
  });
  assert.deepEqual(await scopeFor("orders.cancel", "ada"), { kind: "none" });
  assert.equal(await can("orders.cancel", "ada", { id: "o1" }), false);
});

test("an error reading the role is not an answer: it propagates, nothing is allowed", async () => {
  const { can } = createNamedPermissions({
    rules: () => rules,
    subjectOf: async () => {
      throw new Error("db down");
    },
    rowInScope: async () => true,
  });
  await assert.rejects(can("invoices.export", "ada"), /db down/);
});

test("a limited grant refuses can() without an id: a forgotten id never opens any row", async () => {
  const { can, assertCan } = make();
  assert.equal(await can("orders.cancel", "ada"), false);
  assert.equal(asked.length, 0);
  await assert.rejects(
    assertCan("orders.cancel", "ada"),
    (e) => e instanceof PermissionRefused && e.status === 403 && /pass the id/.test(e.message),
  );
});

test("canSome says whether the permission is held over some rows, for a menu", async () => {
  const { canSome } = make();
  assert.equal(await canSome("orders.cancel", "ada"), true);
  assert.equal(await canSome("orders.cancel", "bob"), true);
  assert.equal(await canSome("orders.cancel", "nobody"), false);
  assert.equal(await canSome("orders.destroy", "root"), false);
  assert.equal(await canSome("orders.cancel", "root"), true);
});

test("a scope that answers a shape nobody knows closes the row, never opens it", async () => {
  const { createNamedPermissions } = await import("./service.ts");
  const service = createNamedPermissions({
    rules: () => ({ version: 1, permissions: [{ id: "p1", name: "orders.cancel", table: "orders" }], roles: { r_a: { p1: "own" } }, profiles: {} }) as never,
    subjectOf: async () => ({ role: { id: "r_a", bypass: false }, profileIds: [] }),
    scope: { filterFor: async () => ({ kind: "weird" }) as never },
    rowInScope: async () => true,
  });
  assert.equal(await service.can("orders.cancel", "u", { id: "1" }), false);
  assert.equal(await service.canSome("orders.cancel", "u"), false);
});
