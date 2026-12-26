import assert from "node:assert/strict";
import { test } from "node:test";

import { decide } from "./decide.ts";
import {
  activeProfiles,
  type Caller,
  activeProfileIds,
  changeAs,
  changeProfile,
  ProfileRefused,
  grant,
  grantFor,
  isBelow,
  type ProfileHolders,
  profileGrants,
  readProfiles,
  withoutProfile,
} from "./profiles-file.ts";

/** A small tree: Manager above Seller and Courier; Subscriber alone and automatic. */
const valid = {
  version: 1,
  profiles: [
    { id: "p_mgr", name: "Manager", autoGive: false, givenByRoles: ["r_hr"] },
    { id: "p_seller", name: "Seller", parent: "p_mgr", autoGive: false, availableFor: ["r_user", "r_staff"], givenByRoles: [] },
    { id: "p_cou", name: "Courier", parent: "p_mgr", autoGive: false, givenByRoles: [] },
    { id: "p_sub", name: "Subscriber", autoGive: true, givenByRoles: [] },
  ],
  rules: {
    orders: { p_mgr: { read: "granted" }, p_seller: { read: "granted", create: "granted" } },
  },
};

function fileOf(document: unknown) {
  const result = readProfiles(document);
  assert.ok(result.ok, result.ok ? "" : result.errors.join("; "));
  return result.file;
}

test("a valid file is read", () => {
  assert.equal(readProfiles(valid).ok, true);
});

test("an invalid file is refused whole, with the path of each problem", () => {
  const result = readProfiles({
    version: 2,
    profiles: [
      { id: "p_a", name: "Seller", autoGive: "yes" },
      { id: "p_a", name: "Seller", parent: "p_zzz", autoGive: false, availableFor: "all" },
    ],
    rules: { orders: { p_ghost: { fly: "granted", read: "denied" } }, carts: 1 },
  });
  assert.equal(result.ok, false);
  const errors = result.ok ? "" : result.errors.join("\n");
  assert.match(errors, /version must be 1/);
  assert.match(errors, /profiles\.0\.autoGive/);
  assert.match(errors, /rules\.orders\.p_ghost: no profile has this id/);
  assert.match(errors, /rules\.orders\.p_ghost\.fly/);
  assert.match(errors, /rules\.orders\.p_ghost\.read must be "granted"/);
  assert.match(errors, /rules\.carts must be an object/);
  assert.match(errors, /profiles\.1\.id p_a is used twice/);
  assert.match(errors, /profiles\.1\.name Seller is used twice/);
  assert.match(errors, /profiles\.1\.availableFor/);
  assert.match(errors, /parent p_zzz does not exist/);
});

test("not an object is refused", () => {
  assert.equal(readProfiles(null).ok, false);
  assert.equal(readProfiles([]).ok, false);
});

test("parents that make a loop, or a profile its own parent, are refused", () => {
  const loop = readProfiles({
    version: 1,
    profiles: [
      { id: "a", name: "A", parent: "b", autoGive: false },
      { id: "b", name: "B", parent: "a", autoGive: false },
      { id: "c", name: "C", parent: "c", autoGive: false },
    ],
  });
  assert.equal(loop.ok, false);
  const errors = loop.ok ? "" : loop.errors.join("\n");
  assert.match(errors, /make a loop/);
  assert.match(errors, /its own parent/);
});

test("isBelow is strict and follows the branch", () => {
  const { profiles } = fileOf(valid);
  assert.equal(isBelow(profiles, "p_seller", "p_mgr"), true);
  assert.equal(isBelow(profiles, "p_mgr", "p_mgr"), false);
  assert.equal(isBelow(profiles, "p_mgr", "p_seller"), false);
  assert.equal(isBelow(profiles, "p_seller", "p_cou"), false);
});

test("the grants of the profiles a person holds feed the rule", () => {
  const file = fileOf(valid);
  assert.deepEqual(profileGrants(file, ["p_seller", "p_mgr"], "r_user", "orders", "create"), [false, true]);
  assert.equal(decide(undefined, profileGrants(file, ["p_seller"], "r_user", "orders", "create")), true);
  assert.equal(decide(undefined, profileGrants(file, ["p_seller"], "r_user", "orders", "delete")), false);
});

test("a profile whose role is no longer allowed stays held but is inactive", () => {
  const file = fileOf(valid);
  assert.deepEqual(activeProfiles(file, ["p_seller"], "r_other"), []);
  assert.equal(decide(undefined, profileGrants(file, ["p_seller"], "r_other", "orders", "read")), false);
  assert.equal(activeProfiles(file, ["p_seller"], "r_user").length, 1);
});

test("a profile removed from the file gives nothing", () => {
  const file = fileOf({ version: 1, profiles: [{ id: "p_sub", name: "Subscriber", autoGive: true, givenByRoles: [] }], rules: {} });
  assert.deepEqual(profileGrants(file, ["p_seller"], "r_user", "orders", "read"), []);
});

function holders() {
  const log: string[] = [];
  const store: ProfileHolders = {
    add: async (user, id) => void log.push(`add ${user} ${id}`),
    remove: async (user, id) => void log.push(`remove ${user} ${id}`),
  };
  return { store, log };
}

const file = fileOf(valid);
const caller = (extra: Partial<Caller>): Caller => ({ id: "max", roleId: "r_user", isAdmin: false, profileIds: [], ...extra });
const run = async (
  who: Caller | null,
  profile: string,
  options: { action?: "give" | "take"; userId?: string; userRoleId?: string | null } = {},
) => {
  const { store, log } = holders();
  const result = await changeProfile(file, store, {
    action: options.action ?? "give",
    userId: options.userId ?? "lea",
    userRoleId: options.userRoleId === undefined ? "r_user" : options.userRoleId,
    profile,
    caller: who,
  });
  return { result, log };
};

test("a role listed on a profile gives it and all those below it", async () => {
  const hr = caller({ roleId: "r_hr" });
  assert.deepEqual((await run(hr, "Manager")).log, ["add lea p_mgr"]);
  assert.deepEqual((await run(hr, "Seller")).log, ["add lea p_seller"]);
  assert.deepEqual((await run(hr, "Courier", { action: "take" })).log, ["remove lea p_cou"]);
  assert.equal((await run(hr, "Subscriber")).result.done, false, "another branch is out of reach");
});

test("a profile gives and takes away those strictly below it, never its own level or above", async () => {
  const manager = caller({ profileIds: ["p_mgr"] });
  assert.deepEqual((await run(manager, "Courier")).log, ["add lea p_cou"]);
  assert.equal((await run(manager, "Manager")).result.done, false);
  const seller = caller({ profileIds: ["p_seller"] });
  assert.equal((await run(seller, "Courier")).result.done, false);
  assert.equal((await run(seller, "Manager")).result.done, false);
});

test("the powers of several profiles add up", async () => {
  const both = caller({ profileIds: ["p_seller", "p_mgr"] });
  assert.deepEqual((await run(both, "Courier")).log, ["add lea p_cou"]);
});

test("the Admin of the application gives any profile", async () => {
  assert.deepEqual((await run(caller({ isAdmin: true }), "Subscriber")).log, ["add lea p_sub"]);
});

test("a signed-in person never changes their own profiles, Admin included", async () => {
  for (const who of [caller({ roleId: "r_hr" }), caller({ isAdmin: true })]) {
    const { result, log } = await run(who, "Courier", { userId: who.id });
    assert.equal(result.done, false);
    assert.deepEqual(log, []);
  }
});

test("a profile is not given to a person whose role it is not open to, by any way", async () => {
  const admin = caller({ isAdmin: true });
  const refused = await run(admin, "Seller", { userRoleId: "r_other" });
  assert.equal(refused.result.done, false);
  assert.match(!refused.result.done ? refused.result.message : "", /not available for the role/);
  assert.deepEqual(refused.log, []);
  assert.equal((await run(admin, "Seller", { userRoleId: "r_user" })).result.done, true);
});

test("taking a profile away is never refused for availability", async () => {
  const { log } = await run(caller({ isAdmin: true }), "Seller", { action: "take", userRoleId: "r_other" });
  assert.deepEqual(log, ["remove lea p_seller"]);
});

test("with no one signed in, only a profile marked automatic changes, and still only if available", async () => {
  assert.deepEqual((await run(null, "Subscriber")).log, ["add lea p_sub"]);
  const refused = await run(null, "Courier");
  assert.equal(refused.result.done, false);
  assert.equal(!refused.result.done && refused.result.status, 403);
  assert.deepEqual(refused.log, []);
});

test("a profile that does not exist is refused and nothing is written", async () => {
  const { result, log } = await run(caller({ isAdmin: true }), "Ghost");
  assert.deepEqual(result, { done: false, status: 404, message: "No profile Ghost" });
  assert.deepEqual(log, []);
});

test("the demo profiles of the shared project are a valid file", async () => {
  const { readFile } = await import("node:fs/promises");
  const demo = JSON.parse(await readFile(new URL("../examples/demo-profiles.json", import.meta.url), "utf8"));
  const read = readProfiles(demo);
  assert.ok(read.ok, read.ok ? "" : read.errors.join("; "));
  const courier = read.file.profiles.find((profile) => profile.name === "Courier");
  assert.deepEqual(courier?.availableFor, ["r_manager", "r_support"]);
  assert.equal(courier?.autoGive, true);
  assert.equal(isBelow(read.file.profiles, "p_courier", "p_delivery_lead"), true);
  assert.equal(isBelow(read.file.profiles, "p_driver", "p_delivery_lead"), true);
});

test("deleting a profile removes its rules and moves the profiles under it up", () => {
  const file = fileOf({
    version: 1,
    profiles: [
      { id: "a", name: "A", autoGive: false, givenByRoles: [] },
      { id: "b", name: "B", parent: "a", autoGive: false, givenByRoles: [] },
      { id: "c", name: "C", parent: "b", autoGive: false, givenByRoles: [] },
    ],
    rules: { orders: { a: { read: "granted" }, b: { read: "granted" }, c: { read: "granted" } } },
  });
  const after = withoutProfile(file, "b");
  assert.deepEqual(after.profiles.map((p) => [p.id, p.parent]), [["a", undefined], ["c", "a"]]);
  assert.deepEqual(Object.keys(after.rules.orders ?? {}), ["a", "c"]);
  // Deleting only closes: nothing is granted that was not before.
  for (const id of ["a", "c"]) assert.equal(profileGrants(after, [id], null, "orders", "read")[0], true);
  assert.deepEqual(profileGrants(after, ["b"], null, "orders", "read"), []);
});

test("grant gives the active profiles that grant, and none for an inactive or silent one", async () => {
  const store = { profileIdsOf: async () => ["p_mgr", "p_seller", "p_cou"] };
  const asked = { userId: "lea", roleId: "r_user", table: "orders", action: "create" as const };
  assert.deepEqual(await grant(store, file, asked), { granted: true, profileIds: ["p_seller"] });
  assert.deepEqual(await grant(store, file, { ...asked, action: "read" }), { granted: true, profileIds: ["p_mgr", "p_seller"] });
  assert.deepEqual(await grant(store, file, { ...asked, action: "delete" }), { granted: false, profileIds: [] });
  // Seller is not open to this role: inactive, so it grants nothing.
  assert.deepEqual(await grant(store, file, { ...asked, roleId: "r_other", action: "create" }), { granted: false, profileIds: [] });
  assert.deepEqual(await grant({ profileIdsOf: async () => [] }, file, asked), { granted: false, profileIds: [] });
});

test("activeProfileIds lists the profiles that count for the role, as grant reads them", async () => {
  const store = { profileIdsOf: async () => ["p_seller", "p_cou", "p_gone"] };
  assert.deepEqual(await activeProfileIds(store, file, "lea", "r_user"), ["p_seller", "p_cou"]);
  assert.deepEqual(await activeProfileIds(store, file, "lea", "r_other"), ["p_cou"]);
  assert.deepEqual(await activeProfileIds(store, file, "lea", null), ["p_cou"]);
});

// The blocks "Give a profile" and "Take a profile away": roles read again from the core by id.
const ROLES: Record<string, { id: string; isAdmin: boolean }> = {
  boss: { id: "r_admin", isAdmin: true },
  hr: { id: "r_hr", isAdmin: false },
  max: { id: "r_user", isAdmin: false },
  lea: { id: "r_user", isAdmin: false },
  sam: { id: "r_other", isAdmin: false },
};
const roles = { roleIdOf: async (id: string) => ROLES[id] ?? null };
const block = async (
  action: "give" | "take",
  user: string,
  profile: string,
  callerId?: string,
  held: Record<string, string[]> = {},
) => {
  const { store, log } = holders();
  const both = { ...store, profileIdsOf: async (id: string) => held[id] ?? [] };
  const result = await changeAs(file, both, roles, {
    action,
    user,
    profile,
    caller: callerId === undefined ? undefined : { id: callerId },
  });
  return { result, log };
};
const refusedWith = (status: number) => (error: unknown) =>
  error instanceof ProfileRefused && error.status === status;

test("block: the role of the giver comes from the core, and a role listed gives", async () => {
  const { result, log } = await block("give", "lea", "Manager", "hr");
  assert.deepEqual(result, { done: true });
  assert.equal(log.length, 1);
});

test("block: a person gives nothing to themselves", async () => {
  await assert.rejects(block("give", "boss", "Seller", "boss"), refusedWith(403));
});

test("block: a profile not open to the role of the receiver is refused with a 403", async () => {
  await assert.rejects(block("give", "sam", "Seller", "boss"), refusedWith(403));
});

test("block: a giver whose role is not allowed in the tree is refused and nothing is written", async () => {
  const { store, log } = holders();
  await assert.rejects(
    changeAs(file, { ...store, profileIdsOf: async () => [] }, roles, {
      action: "give",
      user: "lea",
      profile: "Seller",
      caller: { id: "max" },
    }),
    refusedWith(403),
  );
  assert.equal(log.length, 0);
});

test("block: a giver who holds a profile above gives the ones below", async () => {
  const { result } = await block("give", "lea", "Seller", "max", { max: ["p_mgr"] });
  assert.deepEqual(result, { done: true });
});

test("block: with no one signed in, only an automatic profile changes", async () => {
  assert.deepEqual((await block("give", "lea", "Subscriber")).result, { done: true });
  await assert.rejects(block("give", "lea", "Seller"), refusedWith(403));
  await assert.rejects(block("take", "lea", "Seller"), refusedWith(403));
});

test("block: a caller unknown to the core has no role and gives nothing", async () => {
  await assert.rejects(block("give", "lea", "Seller", "ghost"), refusedWith(403));
});

test("block: an unknown profile is a 404", async () => {
  await assert.rejects(block("give", "lea", "Nobody", "boss"), refusedWith(404));
});

test("block: taking away is allowed to a giver, and refused to anyone else", async () => {
  assert.deepEqual((await block("take", "sam", "Seller", "boss")).result, { done: true });
  await assert.rejects(block("take", "lea", "Seller", "max"), refusedWith(403));
});

test("grantFor gives the active profiles named that grant, as grant does for a person", async () => {
  const asked = { roleId: "r_user", table: "orders", action: "create" as const };
  assert.deepEqual(grantFor(file, { ...asked, profileIds: ["p_seller", "p_cou"] }), {
    granted: true,
    profileIds: ["p_seller"],
  });
  assert.deepEqual(grantFor(file, { ...asked, profileIds: ["p_cou"] }), { granted: false, profileIds: [] });
  assert.deepEqual(grantFor(file, { ...asked, profileIds: [] }), { granted: false, profileIds: [] });
});

test("grantFor ignores a profile not open to the role, and one that left the file", async () => {
  const asked = { table: "orders", action: "create" as const };
  // p_seller is open to r_user and r_staff only.
  assert.equal(grantFor(file, { ...asked, roleId: "r_other", profileIds: ["p_seller"] }).granted, false);
  assert.equal(grantFor(file, { ...asked, roleId: "r_user", profileIds: ["p_gone"] }).granted, false);
});

test("grant and grantFor agree for the same profiles", async () => {
  const store = { profileIdsOf: async () => ["p_seller", "p_mgr"] };
  const asked = { roleId: "r_user", table: "orders", action: "read" as const };
  assert.deepEqual(
    await grant(store, file, { ...asked, userId: "lea" }),
    grantFor(file, { ...asked, profileIds: ["p_seller", "p_mgr"] }),
  );
});
