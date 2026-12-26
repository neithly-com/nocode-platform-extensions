import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";
import type { RolesStore } from "./role-of.ts";

// After the stubs: a static import would be resolved before them, and the files name each other without `.ts`.
const { readPermissions } = await import("./permissions-file.ts");
const { giveRole, giveRoleAs, roleOf, roleRefOf } = await import("./role-of.ts");

const FILE = JSON.stringify({
  version: 1,
  adminBypass: true,
  defaultRole: "r_user",
  tables: ["clients"],
  roles: [
    { id: "r_admin", name: "Admin", system: true },
    { id: "r_user", name: "User" },
    { id: "r_mgr", name: "Manager" },
    { id: "r_sup", name: "Support", parent: "r_mgr" },
    { id: "r_other", name: "Other" },
  ],
});
const parsed = readPermissions(FILE);
assert.ok("permissions" in parsed);
const file = parsed.permissions;

/** A store in memory: the role id of each person, and what was written. */
function storeOf(given: Record<string, string>) {
  const writes: string[] = [];
  const store: RolesStore = {
    copyOldRolesOnce: async () => {},
    roleIdOf: async (id) => given[id] ?? null,
    countWithRole: async (roleId) => Object.values(given).filter((id) => id === roleId).length,
    writeRoleId: async (id, roleId) => {
      writes.push(`${id}:${roleId}`);
      if (roleId === null) delete given[id];
      else given[id] = roleId;
    },
  };
  return { store, writes };
}

test("the role of a person is the one they were given, by name", async () => {
  assert.equal(await roleOf(file, storeOf({ ada: "r_mgr" }).store, "ada"), "Manager");
});

test("a person with no row has the default role, never Admin", async () => {
  assert.equal(await roleOf(file, storeOf({}).store, "lea"), "User");
});

test("a role taken out of the file gives its people no role at all: nothing opens by the default role", async () => {
  const logged: unknown[] = [];
  const error = console.error;
  console.error = (...line: unknown[]) => logged.push(line.join(" "));
  try {
    assert.equal(await roleOf(file, storeOf({ ada: "r_gone" }).store, "ada"), null);
    assert.equal(await roleRefOf(file, storeOf({ ada: "r_gone" }).store, "ada"), null);
    // The name an old column had and the file lacks keeps a row the file does not know: the same.
    assert.equal(await roleOf(file, storeOf({ ada: "unknown:Shop Manager" }).store, "ada"), null);
  } finally {
    console.error = error;
  }
  assert.equal(logged.length, 3);
  assert.match(String(logged[0]), /not in permissions.json/);
});

test("a rename loses no one: the database holds the id", async () => {
  const renamed = readPermissions(FILE.replace('"Manager"', '"Boss"'));
  assert.ok("permissions" in renamed);
  assert.equal(await roleOf(renamed.permissions, storeOf({ ada: "r_mgr" }).store, "ada"), "Boss");
});

test("the file refuses a default role that is Admin, a duplicate id and a missing default", () => {
  const bad = (change: (value: Record<string, unknown>) => void) => {
    const value = JSON.parse(FILE);
    change(value);
    return readPermissions(JSON.stringify(value));
  };
  assert.ok("problems" in bad((v) => (v.defaultRole = "r_admin")));
  assert.ok("problems" in bad((v) => (v.defaultRole = "r_nope")));
  assert.ok("problems" in bad((v) => ((v.roles as unknown[])[3] = { id: "r_user", name: "Other" })));
  assert.ok("problems" in bad((v) => ((v.roles as { parent?: string }[])[2]!.parent = "r_ghost")));
  // Two roles under each other make a cycle.
  assert.ok("problems" in bad((v) => ((v.roles as { parent?: string }[])[2]!.parent = "r_sup")));
  assert.ok("problems" in readPermissions("{"));
});

test("a file without Admin is completed, never refused for it", () => {
  const value = JSON.parse(FILE);
  value.roles = value.roles.filter((role: { id: string }) => role.id !== "r_admin");
  const read = readPermissions(JSON.stringify(value));
  assert.ok("permissions" in read);
  assert.equal(read.permissions.roles[0]?.id, "r_admin");
});

test("the admin API gives a role by name, and refuses one the file does not have", async () => {
  const { store, writes } = storeOf({});
  await giveRole(file, store, "ada", "Support");
  assert.deepEqual(writes, ["ada:r_sup"]);
  await assert.rejects(giveRole(file, store, "ada", "Nope"), /No role Nope/);
  assert.equal(writes.length, 1);
});

test("giving a role: no one without a caller", async () => {
  const { store, writes } = storeOf({});
  await assert.rejects(giveRoleAs(file, store, null, "bob", "Support"), /without a signed-in/);
  assert.deepEqual(writes, []);
});

test("giving a role: no one changes their own", async () => {
  const { store } = storeOf({ ada: "r_mgr" });
  await assert.rejects(giveRoleAs(file, store, { id: "ada" }, "ada", "Support"), /own role/);
});

test("giving a role: only a role placed below the caller's", async () => {
  const { store, writes } = storeOf({ ada: "r_mgr" });
  await giveRoleAs(file, store, { id: "ada" }, "bob", "Support");
  assert.deepEqual(writes, ["bob:r_sup"]);
  const none = storeOf({ ada: "r_sup" });
  await assert.rejects(giveRoleAs(file, none.store, { id: "ada" }, "bob", "Manager"), /may not give/);
  assert.deepEqual(none.writes, []);
  // Neither its own role, nor one on another branch.
  await assert.rejects(giveRoleAs(file, store, { id: "ada" }, "bob", "Manager"), /may not give/);
  await assert.rejects(giveRoleAs(file, store, { id: "ada" }, "bob", "Other"), /may not give/);
  assert.deepEqual(writes, ["bob:r_sup"]);
});

test("giving a role: Admin is given by an Admin alone, even if a role could give anything else", async () => {
  const manager = storeOf({ ada: "r_mgr" });
  await assert.rejects(giveRoleAs(file, manager.store, { id: "ada" }, "bob", "Admin"), /Admin alone/);
  const admin = storeOf({ ada: "r_admin" });
  await giveRoleAs(file, admin.store, { id: "ada" }, "bob", "Admin");
  assert.deepEqual(admin.writes, ["bob:r_admin"]);
});

test("giving a role replaces the old one: the caller must be able to take that one away", async () => {
  // A Support may not demote a Manager: that role is above it.
  const { store, writes } = storeOf({ ada: "r_sup", bob: "r_mgr" });
  await assert.rejects(giveRoleAs(file, store, { id: "ada" }, "bob", "Support"), /may not/);
  assert.deepEqual(writes, []);
  const demote = storeOf({ ada: "r_mgr", bob: "r_admin", cy: "r_admin" });
  await assert.rejects(giveRoleAs(file, demote.store, { id: "ada" }, "bob", "Support"), /take away Admin/);
});

test("the last Admin is never taken away", async () => {
  const { store, writes } = storeOf({ ada: "r_admin", bob: "r_admin" });
  await giveRoleAs(file, store, { id: "ada" }, "bob", "User");
  assert.deepEqual(writes, ["bob:r_user"]);
  // A count that says one, whatever the rows: the guard holds on its own.
  const alone = storeOf({ ada: "r_admin", bob: "r_admin" });
  alone.store.countWithRole = async () => 1;
  await assert.rejects(giveRoleAs(file, alone.store, { id: "ada" }, "bob", "User"), /last Admin/);
  assert.deepEqual(alone.writes, []);
});

test("an error of the store is not hidden: the application takes it as no role", async () => {
  const store: RolesStore = {
    copyOldRolesOnce: async () => {},
    roleIdOf: async () => {
      throw new Error("down");
    },
    countWithRole: async () => 0,
    writeRoleId: async () => {},
  };
  await assert.rejects(roleOf(file, store, "ada"), /down/);
});

test("the default role stands apart: a role that gives another moves a person from it and back", async () => {
  // Everyone starts as User, which is not below Manager, yet a Manager names a Support and undoes it.
  const { store, writes } = storeOf({ ada: "r_mgr" });
  await giveRoleAs(file, store, { id: "ada" }, "bob", "Support");
  await giveRoleAs(file, store, { id: "ada" }, "bob", "User");
  await giveRoleAs(file, store, { id: "ada" }, "bob", "Support");
  await giveRoleAs(file, store, { id: "ada" }, "bob", null);
  assert.deepEqual(writes, ["bob:r_sup", "bob:r_user", "bob:r_sup", "bob:null"]);
});

test("the default role is given only by a role that can give another one", async () => {
  // Support has nothing below it: it gives no role, not even the default one.
  const { store, writes } = storeOf({ ada: "r_sup" });
  await assert.rejects(giveRoleAs(file, store, { id: "ada" }, "bob", "User"), /gives no role/);
  assert.deepEqual(writes, []);
});

test("the role by id says whether it passes every rule: the Admin only, and only with the bypass on", async () => {
  const { store } = storeOf({ ada: "r_admin", bob: "r_mgr" });
  assert.deepEqual(await roleRefOf(file, store, "ada"), { id: "r_admin", bypass: true });
  assert.deepEqual(await roleRefOf(file, store, "bob"), { id: "r_mgr", bypass: false });
  assert.deepEqual(await roleRefOf(file, store, "nobody"), { id: "r_user", bypass: false });
  const off = readPermissions(JSON.stringify({ ...JSON.parse(FILE), adminBypass: false }));
  assert.ok("permissions" in off);
  assert.deepEqual(await roleRefOf(off.permissions, store, "ada"), { id: "r_admin", bypass: false });
});

const { withoutRole } = await import("./permissions-file.ts");

test("the rights are rules by table, role id and action, and a wrong one refuses the file", () => {
  const base = JSON.parse(FILE);
  const read = (rules: unknown) => readPermissions(JSON.stringify({ ...base, rules }));
  const ok = read({ clients: { r_mgr: { read: "granted", delete: "denied" } } });
  assert.ok("permissions" in ok);
  assert.deepEqual(ok.permissions.rules, { clients: { r_mgr: { read: "granted", delete: "denied" } } });
  // "none" is what a cell writes to clear a verdict: no entry.
  const cleared = read({ clients: { r_mgr: { read: "none", create: "granted" } } });
  assert.ok("permissions" in cleared);
  assert.deepEqual(cleared.permissions.rules, { clients: { r_mgr: { create: "granted" } } });
  for (const bad of [
    { clients: { r_mgr: { read: "yes" } } },
    { clients: { r_mgr: { fly: "granted" } } },
    { orders: { r_mgr: { read: "granted" } } },
    [],
  ]) {
    assert.ok("problems" in read(bad), JSON.stringify(bad));
  }
});

test("removing a role moves its children up, and takes its rules with it", () => {
  const base = JSON.parse(FILE);
  const withRules = readPermissions(
    JSON.stringify({
      ...base,
      rules: { clients: { r_mgr: { read: "granted" }, r_sup: { read: "granted" } } },
    }),
  );
  assert.ok("permissions" in withRules);
  const after = withoutRole(withRules.permissions, "r_mgr");
  assert.equal(after.roles.find((role) => role.id === "r_sup")?.parent, "r_admin");
  assert.deepEqual(after.rules, { clients: { r_sup: { read: "granted" } } });
  // Neither Admin nor the default role goes this way.
  assert.equal(withoutRole(withRules.permissions, "r_admin"), withRules.permissions);
  assert.equal(withoutRole(withRules.permissions, "r_user"), withRules.permissions);
});

test("the rows of a raw query are read from the array of the driver of Drizzle 1.0 or from { rows }", async () => {
  const { rowsOf } = await import("./drizzle-store.ts");
  assert.deepEqual(rowsOf([{ n: 2 }]), [{ n: 2 }]);
  assert.deepEqual(rowsOf({ rows: [{ n: 3 }] }), [{ n: 3 }]);
});

test("the file of the package comes with the code, and a path of the environment replaces it", async () => {
  const { permissionsData } = await import("./permissions-data.ts");
  const shipped = permissionsData();
  assert.equal(shipped.defaultRole, "r_user");
  assert.ok(shipped.roles.some((role) => role.id === "r_admin"));
});

/**
 * A store whose every read waits for the others to have read: without a lock, both see two Admins.
 * With `connections`, it is a pool: the plain methods each take one for their time, and `serialized`
 * holds one for the whole call and gives `work` a store that takes none (as the transaction does).
 */
function racingStore(locked: boolean, connections = Infinity) {
  const given: Record<string, string> = { ada: "r_admin", bob: "r_admin" };
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  let free = connections;
  const waiting: (() => void)[] = [];
  const take = async () => {
    while (free === 0) await new Promise<void>((resolve) => waiting.push(resolve));
    free -= 1;
  };
  const release = () => {
    free += 1;
    waiting.shift()?.();
  };
  const using = async <T,>(work: () => Promise<T>) => {
    await take();
    try {
      return await work();
    } finally {
      release();
    }
  };
  const methods = (pooled: boolean) => {
    const run = <T,>(work: () => Promise<T>) => (pooled ? using(work) : work());
    return {
      copyOldRolesOnce: async () => {},
      roleIdOf: (id: string) =>
        run(async () => {
          await tick();
          return given[id] ?? null;
        }),
      countWithRole: (roleId: string) =>
        run(async () => {
          await tick();
          return Object.values(given).filter((id) => id === roleId).length;
        }),
      writeRoleId: (id: string, roleId: string | null) =>
        run(async () => {
          await tick();
          if (roleId === null) delete given[id];
          else given[id] = roleId;
        }),
    };
  };
  let queue: Promise<unknown> = Promise.resolve();
  const store: RolesStore = {
    ...methods(true),
    ...(locked && {
      serialized: <T,>(work: (held: RolesStore) => Promise<T>) =>
        using(async () => {
          const run = queue.then(() => work(methods(false)));
          queue = run.catch(() => undefined);
          return run;
        }),
    }),
  };
  const demote = () =>
    Promise.allSettled([
      giveRoleAs(file, store, { id: "ada" }, "bob", "User"),
      giveRoleAs(file, store, { id: "bob" }, "ada", "User"),
    ]);
  const admins = () => Object.values(given).filter((id) => id === "r_admin").length;
  return { store, given, demote, admins };
}

test("two Admins who demote each other at the same time leave one: the guard holds under a race", async () => {
  const { demote, admins } = racingStore(true);
  const results = await demote();
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(admins(), 1);
});

test("the same race with no lock loses both Admins: the test above is what holds the guard", async () => {
  const { demote, admins } = racingStore(false);
  await demote();
  assert.equal(admins(), 0);
});

test("more calls at once than connections do not starve the pool: the lock holder needs no other one", { timeout: 5000 }, async () => {
  const pool = racingStore(true, 2);
  pool.given["cy"] = "r_user";
  pool.given["di"] = "r_user";
  // Eight calls on a pool of two: the ones that wait for the lock hold the connections.
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, (_, at) =>
      giveRoleAs(file, pool.store, { id: at % 2 === 0 ? "ada" : "bob" }, at % 2 === 0 ? "cy" : "di", "Support"),
    ),
  );
  assert.ok(results.every((result) => result.status === "fulfilled"));
  assert.equal(pool.given["cy"], "r_sup");
});

test("a chain of three thousand roles is read at once, not in minutes", () => {
  const roles = Array.from({ length: 3000 }, (_, at) => ({
    id: `r_n${at}`,
    name: `Role ${at}`,
    parent: at === 0 ? "r_admin" : `r_n${at - 1}`,
  }));
  const started = Date.now();
  const read = readPermissions(
    JSON.stringify({
      version: 1,
      adminBypass: true,
      defaultRole: "r_n0",
      tables: [],
      roles: [{ id: "r_admin", name: "Admin", system: true }, ...roles],
    }),
  );
  assert.ok("permissions" in read);
  assert.ok(Date.now() - started < 2000);
  // And a cycle in it is still found, once the walk keeps what it has seen.
  const cyclic = readPermissions(
    JSON.stringify({
      version: 1,
      adminBypass: true,
      defaultRole: "r_a",
      tables: [],
      roles: [
        { id: "r_a", name: "A", parent: "r_b" },
        { id: "r_b", name: "B", parent: "r_a" },
      ],
    }),
  );
  assert.ok("problems" in cyclic);
});

test("a person made again has the role kept under their id cleared, before their call goes on", async () => {
  const { default: hook } = await import("./person-created.hook.ts");
  assert.equal(hook.at, "api.person-created@1");
  let deleted = 0;
  const db = {
    delete: () => ({
      where: async () => {
        deleted += 1;
      },
    }),
  };
  await hook.run({ id: "ada", provider: "basic", name: null }, { services: { db } } as never);
  assert.equal(deleted, 1);
});
