import assert from "node:assert/strict";
import { test } from "node:test";

import { hasProfile, type ProfilesStore, peopleOfProfile, profilesOf, removalImpact } from "./profiles-of.ts";
import { readProfiles } from "./profiles-file.ts";

const parsed = readProfiles({
  version: 1,
  profiles: [
    { id: "p_seller", name: "Seller", autoGive: false, givenByRoles: [] },
    { id: "p_courier", name: "Courier", autoGive: false, givenByRoles: [] },
    { id: "p_acc", name: "Accounting", autoGive: false, givenByRoles: [] },
  ],
  rules: {},
});
assert.ok(parsed.ok);
const file = parsed.file;

const held: Record<string, string[]> = { ada: ["p_seller", "p_courier", "p_gone"], bob: ["p_acc"] };
const store: ProfilesStore = {
  profileIdsOf: async (id) => held[id] ?? [],
  peopleOf: async (id) => Object.keys(held).filter((user) => held[user]?.includes(id)),
};

test("a person can hold several profiles, listed by name", async () => {
  assert.deepEqual(await profilesOf(store, file, "ada"), ["Courier", "Seller"]);
});

test("a profile that left the file gives nothing and is not listed", async () => {
  assert.equal((await profilesOf(store, file, "ada")).includes("p_gone"), false);
  assert.equal(await hasProfile(store, file, "ada", "Gone"), false);
});

test("renaming a profile in the file keeps who has it", async () => {
  const renamed = readProfiles({
    version: 1,
    profiles: [{ id: "p_seller", name: "Vendor", autoGive: false, givenByRoles: [] }],
    rules: {},
  });
  assert.ok(renamed.ok);
  assert.deepEqual(await profilesOf(store, renamed.file, "ada"), ["Vendor"]);
});

test("a person with no profile has none", async () => {
  assert.deepEqual(await profilesOf(store, file, "nobody"), []);
});

test("hasProfile tells a held profile from one that is not", async () => {
  assert.equal(await hasProfile(store, file, "ada", "Seller"), true);
  assert.equal(await hasProfile(store, file, "bob", "Seller"), false);
  assert.equal(await hasProfile(store, file, "ada", "Ghost"), false);
});

test("the people of a profile, and none for a profile that does not exist", async () => {
  assert.deepEqual(await peopleOfProfile(store, file, "Seller"), ["ada"]);
  assert.deepEqual(await peopleOfProfile(store, file, "Ghost"), []);
});

test("removing a profile that is still given says how many people lose it", async () => {
  assert.equal(await removalImpact(store, file, "Seller"), 1);
  assert.equal(await removalImpact(store, file, "Ghost"), 0);
});
