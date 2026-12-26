import assert from "node:assert/strict";
import { test } from "node:test";

import type { NamedRules } from "./rules.ts";
import "../../../scripts/provider-stubs.ts";

const { callsWithoutRow, checkRules, unknownPermissions } = await import("./check.ts");


const rules: NamedRules = {
  version: 1,
  permissions: [
    { id: "p1", name: "orders.cancel", table: "orders" },
    { id: "p2", name: "invoices.export" },
  ],
  roles: { r_manager: { p1: "own" }, r_gone: { p2: "all" } },
  profiles: { pf_seller: { p1: "all" } },
};

test("checkRules reports a missing table, a gone role, a scope with no Scope, and profiles with none installed", () => {
  const problems = checkRules(rules, { roleIds: ["r_manager"], tables: ["clients"], scopeInstalled: false });
  assert.equal(problems.length, 4);
  assert.match(problems.join("\n"), /table orders does not exist/);
  assert.match(problems.join("\n"), /role r_gone no longer exists/);
  assert.match(problems.join("\n"), /needs the Scope extension/);
  assert.match(problems.join("\n"), /Profiles extension is not installed/);
});

test("checkRules is silent when everything exists", () => {
  assert.deepEqual(
    checkRules(rules, {
      roleIds: ["r_manager", "r_gone"],
      profileIds: ["pf_seller"],
      tables: ["orders"],
      scopeInstalled: true,
    }),
    [],
  );
});

test("unknownPermissions lists, once and sorted, the names no permission defines", () => {
  assert.deepEqual(unknownPermissions(rules, ["orders.cancel", "b.x", "a.y", "b.x"]), ["a.y", "b.x"]);
});

test("callsWithoutRow flags a call with no id on a permission that has a table", () => {
  assert.deepEqual(
    callsWithoutRow(rules, [
      { name: "orders.cancel", hasId: false },
      { name: "orders.cancel", hasId: true },
      { name: "invoices.export", hasId: false },
    ]),
    ["orders.cancel"],
  );
});
