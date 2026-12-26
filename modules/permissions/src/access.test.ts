import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";
import type { Services } from "./access.ts";

const { readPermissions } = await import("./permissions-file.ts");
const { accessOf, accessSafely } = await import("./access.ts");

const parsed = readPermissions(
  JSON.stringify({
    version: 1,
    adminBypass: true,
    defaultRole: "r_user",
    tables: ["clients"],
    roles: [
      { id: "r_admin", name: "Admin", system: true },
      { id: "r_user", name: "User" },
      { id: "r_mgr", name: "Manager" },
    ],
    rules: { clients: { r_mgr: { read: "granted", delete: "denied" } } },
  }),
);
assert.ok("permissions" in parsed);
const file = parsed.permissions;
const mgr = { id: "r_mgr", bypass: false };
const profilesGrant = (granted: boolean, ids = ["p_seller"]): Services => ({
  profiles: { grant: async () => ({ granted, profileIds: ids }) },
});

test("a person with no role gets nothing", async () => {
  assert.equal((await accessOf(file, null, {}, "u", "clients", "read")).allowed, false);
});

test("Admin passes, a table the file does not protect is not under the rules", async () => {
  const admin = await accessOf(file, { id: "r_admin", bypass: true }, {}, "u", "clients", "delete");
  assert.deepEqual(admin, { allowed: true, bypass: true, grantedBy: { by: "role" }, scope: { kind: "all" } });
  const open = await accessOf(file, { id: "r_user", bypass: false }, {}, "u", "orders", "read");
  assert.equal(open.allowed, true);
});

test("the role wins: its grant needs no profile, its denial is final whatever the profiles say", async () => {
  const granted = await accessOf(file, mgr, {}, "u", "clients", "read");
  assert.deepEqual(granted, { allowed: true, bypass: false, grantedBy: { by: "role" }, scope: { kind: "all" } });
  const denied = await accessOf(file, mgr, profilesGrant(true), "u", "clients", "delete");
  assert.equal(denied.allowed, false);
});

test("with no verdict of the role the profiles decide, and only the profiles that grant are named", async () => {
  const yes = await accessOf(file, mgr, profilesGrant(true, ["p1", "p2"]), "u", "clients", "update");
  assert.deepEqual(yes, {
    allowed: true,
    bypass: false,
    grantedBy: { by: "profiles", profileIds: ["p1", "p2"] },
    scope: { kind: "all" },
  });
  assert.equal((await accessOf(file, mgr, profilesGrant(false), "u", "clients", "update")).allowed, false);
  // No Profiles installed: no grant either.
  assert.equal((await accessOf(file, mgr, {}, "u", "clients", "update")).allowed, false);
});

test("the scope is asked once the right is granted, with who granted it, and `none` closes", async () => {
  const asked: unknown[] = [];
  const scope = (answer: object): Services => ({
    ...profilesGrant(true),
    scope: { scopeOf: async (question) => (asked.push(question), answer as never) },
  });
  const own = await accessOf(file, mgr, scope({ kind: "own", column: "owner_id", userId: "u" }), "u", "clients", "update");
  assert.deepEqual(own.allowed && own.scope, { kind: "own", column: "owner_id", userId: "u" });
  assert.deepEqual(asked[0], {
    userId: "u",
    roleId: "r_mgr",
    table: "clients",
    action: "update",
    grantedBy: { by: "profiles", profileIds: ["p_seller"] },
  });
  const none = await accessOf(file, mgr, scope({ kind: "none" }), "u", "clients", "update");
  assert.equal(none.allowed, false);
});

test("a service that is installed and fails refuses: the error is not read as an answer", async () => {
  const broken: Services = {
    scope: {
      scopeOf: async () => {
        throw new Error("down");
      },
    },
  };
  await assert.rejects(accessOf(file, mgr, broken, "u", "clients", "read"), /down/);
});

test("an answer that cannot be read closes the right, whatever the service says", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const grant = (answer: unknown): Services => ({ profiles: { grant: async () => answer as never } });
    for (const bad of [null, "yes", {}, { granted: "true", profileIds: [] }, { granted: true }, { granted: true, profileIds: [1] }]) {
      assert.equal((await accessOf(file, mgr, grant(bad), "u", "clients", "update")).allowed, false, JSON.stringify(bad));
    }
    const scope = (answer: unknown): Services => ({
      ...profilesGrant(true),
      scope: { scopeOf: async () => answer as never },
    });
    for (const bad of [null, {}, { kind: "everything" }, { kind: "own", column: "c" }, { kind: "group", column: "c", groups: [3] }, { kind: "own", userId: "u" }]) {
      assert.equal((await accessOf(file, mgr, scope(bad), "u", "clients", "update")).allowed, false, JSON.stringify(bad));
    }
  } finally {
    console.error = quiet;
  }
});

test("accessSafely closes on a service that throws and says so in the logs", async () => {
  const logged: string[] = [];
  const quiet = console.error;
  console.error = (message: string) => logged.push(message);
  try {
    const down: Services = { scope: { scopeOf: async () => { throw new Error("down"); } } };
    const answer = await accessSafely(file, mgr, down, "u", "clients", "read");
    assert.equal(answer.allowed, false);
    assert.match(logged.join("\n"), /A service of the rights failed \(down\)/);
    const missing: Services = { scope: { scopeOf: async () => { throw new Error("The list of the extensions installed is missing"); } } };
    assert.equal((await accessSafely(file, mgr, missing, "u", "clients", "read")).allowed, false);
  } finally {
    console.error = quiet;
  }
});

test("a file made to be narrowed by Scope closes every right when Scope is gone, on any database", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const scoped = { ...file, scoped: true };
    const closed = await accessOf(scoped, mgr, profilesGrant(true), "u", "clients", "update");
    assert.equal(closed.allowed, false);
    assert.match(closed.allowed ? "" : closed.reason, /made to be narrowed by Scope/);
    // The role's own grant too: nothing the file marks as limited opens without its limit.
    assert.equal((await accessOf(scoped, mgr, {}, "u", "clients", "read")).allowed, false);
    // Admin still passes: the way back to the screen is never closed.
    const admin = { id: "r_admin", bypass: true };
    assert.equal((await accessOf(scoped, admin, {}, "u", "clients", "update")).allowed, true);
    // A person took the mark off: the rights are as written.
    assert.equal((await accessOf(file, mgr, profilesGrant(true), "u", "clients", "update")).allowed, true);
    // Scope present: its answer decides.
    const back: Services = { ...profilesGrant(true), scope: { scopeOf: async () => ({ kind: "all" }) } };
    assert.equal((await accessOf(scoped, mgr, back, "u", "clients", "update")).allowed, true);
  } finally {
    console.error = quiet;
  }
});
