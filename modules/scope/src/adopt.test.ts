import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";

const { settingsForExistingRights, rightsWithoutScope } = await import("./adopt.ts");
const { settingsProblems } = await import("./settings.ts");

const files = {
  permissions: {
    clients: { r_manager: { read: "granted", update: "granted", delete: "denied" }, r_user: {} },
    orders: { r_manager: { read: "granted" }, r_ghost_denied: { read: "denied" } },
  },
  profiles: { orders: { p_seller: { read: "granted", create: "granted" } } },
} as const;

test("adding Scope to a project with rights writes `all` for each right, so no one loses a row", () => {
  const settings = settingsForExistingRights(files);
  assert.deepEqual(settings.rules, {
    clients: { r_manager: { row: "all" } },
    orders: { r_manager: { row: "all" } },
  });
  assert.deepEqual(settings.profileRules, { orders: { p_seller: { row: "all" } } });
  assert.deepEqual(Object.keys(settings.tables).sort(), ["clients", "orders"]);
  assert.equal(settings.groups.source, "none");
  // The file it writes is sound, and leaves no right without a scope.
  assert.deepEqual(settingsProblems(settings), []);
  assert.deepEqual(rightsWithoutScope(files, settings), []);
});

test("a holder with no granted right gets no rule: it had no row before either", () => {
  const settings = settingsForExistingRights(files);
  assert.equal(settings.rules["clients"]?.["r_user"], undefined);
  // A refusal is not a right: nothing is written for it.
  assert.equal(settings.rules["orders"]?.["r_ghost_denied"], undefined);
});

test("without Profiles the profile rules are empty", () => {
  const settings = settingsForExistingRights({ permissions: files.permissions });
  assert.deepEqual(settings.profileRules, {});
});

test("a right with no scope, from a file edited by hand, is named", () => {
  const settings = settingsForExistingRights(files);
  delete settings.rules["orders"]!["r_manager"];
  settings.profileRules["orders"]!["p_seller"] = { create: "own" };
  assert.deepEqual(rightsWithoutScope(files, settings), [
    { holder: "role", id: "r_manager", table: "orders", action: "read" },
    { holder: "profile", id: "p_seller", table: "orders", action: "read" },
  ]);
  // A scope for the line covers every action; one for an action covers only it.
  settings.profileRules["orders"]!["p_seller"] = { row: "own" };
  assert.deepEqual(rightsWithoutScope(files, settings).filter((one) => one.holder === "profile"), []);
});

test("a table that is not protected is not Scope's business", () => {
  const settings = settingsForExistingRights(files);
  delete settings.tables["clients"];
  assert.ok(rightsWithoutScope(files, settings).every((one) => one.table !== "clients"));
});
