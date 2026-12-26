import assert from "node:assert/strict";
import { test } from "node:test";

import type { Subject } from "./decide.ts";
import type { NamedRules } from "./rules.ts";
import "../../../scripts/provider-stubs.ts";

const { decide } = await import("./decide.ts");

const rules: NamedRules = {
  version: 1,
  permissions: [
    { id: "p1", name: "orders.cancel", table: "orders" },
    { id: "p2", name: "invoices.export" },
  ],
  roles: {
    r_manager: { p1: "group" },
    r_support: { p1: "denied" },
    r_user: { p2: "all" },
  },
  profiles: {
    pf_seller: { p1: "own" },
    pf_courier: { p1: "all" },
    pf_accounting: { p2: "all" },
  },
};
const subject = (role: string | null, profileIds: string[] = [], bypass = false): Subject => ({
  role: role === null ? null : { id: role, bypass },
  profileIds,
});

test("an unknown permission refuses everyone, Admin without bypass included", () => {
  assert.deepEqual(decide(rules, "nope.x", subject("r_manager"), true), { kind: "none" });
  assert.deepEqual(decide(rules, "nope.x", subject("r_admin", [], false), true), { kind: "none" });
});

test("Admin with bypass passes every defined permission", () => {
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_admin", [], true), true), { kind: "all" });
});

test("a role grant gives its scope", () => {
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_manager"), true), {
    kind: "scoped",
    scopes: ["group"],
  });
});

test("the role wins over the profiles: a refusal of the role is final", () => {
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_support", ["pf_courier"]), true), { kind: "none" });
});

test("a role that writes allow also hides what the profiles would give", () => {
  // Manager has group scope; the Courier profile's "all" must not widen it.
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_manager", ["pf_courier"]), true), {
    kind: "scoped",
    scopes: ["group"],
  });
});

test("when the role writes nothing, the profiles decide and their grants add up", () => {
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_user", ["pf_seller"]), true), {
    kind: "scoped",
    scopes: ["own"],
  });
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_user", ["pf_seller", "pf_courier"]), true), {
    kind: "all",
  });
  assert.deepEqual(decide(rules, "invoices.export", subject(null, ["pf_accounting"]), true), { kind: "all" });
});

test("taking a profile away never opens access", () => {
  const some = decide(rules, "orders.cancel", subject("r_user", ["pf_seller", "pf_courier"]), true);
  const fewer = decide(rules, "orders.cancel", subject("r_user", ["pf_seller"]), true);
  assert.equal(some.kind, "all");
  assert.equal(fewer.kind, "scoped");
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_user", []), true), { kind: "none" });
});

test("a scope that cannot apply closes: without Scope the grant refuses, and profiles do not fill the gap", () => {
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_manager", ["pf_courier"]), false), { kind: "none" });
  // A profile's scoped grant does not count without Scope; its "all" grant still does.
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_user", ["pf_seller"]), false), { kind: "none" });
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_user", ["pf_seller", "pf_courier"]), false), {
    kind: "all",
  });
});

test("no role and no profile means no permission", () => {
  assert.deepEqual(decide(rules, "invoices.export", subject(null), true), { kind: "none" });
});

test("a role removed from the file writes nothing: the person keeps nothing from it", () => {
  assert.deepEqual(decide(rules, "orders.cancel", subject("r_gone"), true), { kind: "none" });
});
