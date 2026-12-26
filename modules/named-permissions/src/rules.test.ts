import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";

const { parseRules } = await import("./rules.ts");


const file = (extra: object = {}) =>
  JSON.stringify({
    version: 1,
    permissions: [
      { id: "p1", name: "orders.cancel", table: "orders" },
      { id: "p2", name: "invoices.export" },
    ],
    roles: { r_manager: { p1: "group" } },
    profiles: { pf_seller: { p1: "own" } },
    ...extra,
  });

test("a valid file is read as written", () => {
  const rules = parseRules(file());
  assert.equal(rules.permissions[0]?.name, "orders.cancel");
  assert.equal(rules.roles.r_manager?.p1, "group");
});

test("a file that is not JSON, or has another version, is refused with a sentence", () => {
  assert.throws(() => parseRules("{"), /not valid JSON/);
  assert.throws(() => parseRules(file({ version: 2 })), /version must be 1/);
});

test("a name must look like orders.cancel, and ids and names are unique", () => {
  assert.throws(() => parseRules(file({ permissions: [{ id: "a", name: "cancel" }] })), /orders.cancel/);
  assert.throws(
    () => parseRules(file({ permissions: [{ id: "a", name: "a.b" }, { id: "a", name: "a.c" }] })),
    /used twice/,
  );
  assert.throws(
    () => parseRules(file({ permissions: [{ id: "a", name: "a.b" }, { id: "b", name: "a.b" }] })),
    /used twice/,
  );
});

test("a grant to a permission that does not exist is refused", () => {
  assert.throws(() => parseRules(file({ roles: { r: { nope: "all" } } })), /no permission has this id/);
});

test("a scope needs a table, and a value is one of the known ones", () => {
  assert.throws(
    () => parseRules(file({ roles: { r: { p2: "own" } } })),
    /no table, so no scope/,
  );
  assert.throws(() => parseRules(file({ profiles: { p: { p1: "denied" } } })), /must be none, all, own/);
  assert.throws(() => parseRules(file({ profiles: { p: { p1: "mine" } } })), /must be none, all, own/);
  assert.throws(() => parseRules(file({ roles: { r: { p1: {} } } })), /must be none, all, own/);
});

test("a role may hold denied or none, a profile none", () => {
  const rules = parseRules(file({ roles: { r: { p1: "denied", p2: "none" } }, profiles: { p: { p1: "none" } } }));
  assert.equal(rules.roles.r?.p1, "denied");
});

test("the codes of Scope are read: group+1 to group+3, group-1 to group-3, and no others", () => {
  const rules = parseRules(file({ roles: { r: { p1: "group+2" } }, profiles: { p: { p1: "group-3" } } }));
  assert.equal(rules.roles.r?.p1, "group+2");
  assert.throws(() => parseRules(file({ roles: { r: { p1: "group+4" } } })), /must be none, all, own/);
  assert.throws(() => parseRules(file({ roles: { r: { p1: "group+0" } } })), /must be none, all, own/);
  assert.throws(() => parseRules(file({ roles: { r: { p2: "group-1" } } })), /no table, so no scope/);
});
