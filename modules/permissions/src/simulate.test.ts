import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";

const { readPermissions } = await import("./permissions-file.ts");
const { simulatePermissions } = await import("./simulate.ts");

const parse = (value: object) => {
  const result = readPermissions(JSON.stringify(value));
  assert.ok("permissions" in result);
  return result.permissions;
};
const base = {
  version: 1,
  adminBypass: true,
  defaultRole: "r_user",
  tables: ["orders", "clients"],
  roles: [
    { id: "r_admin", name: "Admin", system: true },
    { id: "r_user", name: "User" },
    { id: "r_mgr", name: "Manager" },
  ],
  rules: {
    orders: { r_mgr: { read: "granted", update: "granted", delete: "denied" } },
  },
};
const row = (rows: { table: string }[], table: string) => rows.find((r) => r.table === table) as never as {
  actions: Record<string, string>;
  from?: Record<string, string>;
  refused?: string[];
};

test("a role alone: what its rules grant, what they refuse, and nothing else", async () => {
  const { rows } = await simulatePermissions(parse(base), {}, { role: "r_mgr", profiles: [] });
  assert.deepEqual(row(rows, "orders").actions, { read: "yes", create: "no", update: "yes", delete: "no" });
  assert.deepEqual(row(rows, "orders").refused, ["delete"]);
  assert.deepEqual(row(rows, "orders").from, { read: "role", update: "role" });
  assert.deepEqual(row(rows, "clients").actions, { read: "no", create: "no", update: "no", delete: "no" });
});

test("Admin passes everywhere and says nothing came from a rule", async () => {
  const { rows } = await simulatePermissions(parse(base), {}, { role: "r_admin", profiles: [] });
  assert.deepEqual(row(rows, "orders").actions, { read: "yes", create: "yes", update: "yes", delete: "yes" });
  assert.equal(row(rows, "orders").from, undefined);
});

test("profiles chosen with no person could grant what the role does not decide: depends", async () => {
  const { rows } = await simulatePermissions(parse(base), {}, { role: "r_mgr", profiles: ["p_seller"] });
  assert.deepEqual(row(rows, "orders").actions, { read: "yes", create: "depends", update: "yes", delete: "no" });
});

test("a person: the profiles of that person are asked, and name where a right comes from", async () => {
  const services = {
    profiles: {
      grant: async (q: { action: string }) =>
        q.action === "create" ? { granted: true, profileIds: ["p_seller"] } : { granted: false, profileIds: [] },
    },
  };
  const { rows } = await simulatePermissions(parse(base), services, { role: "r_mgr", profiles: [], person: "ada" });
  assert.deepEqual(row(rows, "orders").actions, { read: "yes", create: "yes", update: "yes", delete: "no" });
  assert.deepEqual(row(rows, "orders").from, { read: "role", create: "p_seller", update: "role" });
});

test("rules narrowed by Scope: with no person the rows reached depend on who it is", async () => {
  const { rows } = await simulatePermissions(parse({ ...base, scoped: true }), {}, { role: "r_mgr", profiles: [] });
  assert.deepEqual(row(rows, "orders").actions, { read: "depends", create: "no", update: "depends", delete: "no" });
});

test("a role that the rules do not have is an error, never an empty answer", async () => {
  await assert.rejects(simulatePermissions(parse(base), {}, { role: "r_ghost", profiles: [] }), /not in the rules/);
});

const counterOf = (visible: (table: string, scope: unknown) => number | null = () => 3) => ({
  total: async (table: string) => (table === "orders" ? 340 : 20),
  visible: async (table: string, scope: unknown) => visible(table, scope),
});

test("counting: a role that reads all sees every row, a role that cannot read sees none", async () => {
  const { rows } = await simulatePermissions(parse(base), {}, { role: "r_mgr", profiles: [] }, counterOf());
  const orders = rows.find((r) => r.table === "orders");
  const clients = rows.find((r) => r.table === "clients");
  assert.deepEqual([orders?.count, orders?.visible, orders?.total], ["exact", 340, 340]);
  assert.deepEqual([clients?.count, clients?.visible, clients?.total], ["exact", 0, 20]);
});

test("counting: Admin with the bypass sees every row", async () => {
  const { rows } = await simulatePermissions(parse(base), {}, { role: "r_admin", profiles: [] }, counterOf());
  assert.deepEqual([rows[0]?.visible, rows[0]?.total], [340, 340]);
});

test("counting: with Scope and no person the total is known and the rows reached depend", async () => {
  const { rows } = await simulatePermissions(parse({ ...base, scoped: true }), {}, { role: "r_mgr", profiles: [] }, counterOf());
  assert.deepEqual([rows[0]?.count, rows[0]?.visible, rows[0]?.total], ["depends", null, 340]);
});

test("counting: profiles that could grant the read leave the rows reached open", async () => {
  const { rows } = await simulatePermissions(parse(base), {}, { role: "r_user", profiles: ["p_seller"] }, counterOf());
  assert.deepEqual([rows[0]?.count, rows[0]?.visible, rows[0]?.total], ["depends", null, 340]);
});

test("counting: for a person, the rows of their own scope are counted by the column Scope gives", async () => {
  const asked: unknown[] = [];
  const services = { scope: { scopeOf: async () => ({ kind: "own" as const, column: "owner_id", userId: "ada" }) } };
  const { rows } = await simulatePermissions(
    parse({ ...base, scoped: true }),
    services,
    { role: "r_mgr", profiles: [], person: "ada" },
    counterOf((table, scope) => {
      asked.push([table, scope]);
      return 12;
    }),
  );
  assert.deepEqual([rows[0]?.count, rows[0]?.visible, rows[0]?.total], ["exact", 12, 340]);
  assert.deepEqual(asked[0], ["orders", { kind: "own", column: "owner_id", userId: "ada" }]);
});

test("counting: a count that was stopped says too-long, and no number", async () => {
  const services = { scope: { scopeOf: async () => ({ kind: "own" as const, column: "owner_id", userId: "ada" }) } };
  const stopped = { total: async () => 340, visible: async () => null };
  const { rows } = await simulatePermissions(parse({ ...base, scoped: true }), services, { role: "r_mgr", profiles: [], person: "ada" }, stopped);
  assert.deepEqual([rows[0]?.count, rows[0]?.visible, rows[0]?.total], ["too-long", null, 340]);
  const none = await simulatePermissions(parse(base), {}, { role: "r_mgr", profiles: [] }, { total: async () => null, visible: async () => null });
  assert.deepEqual([none.rows[0]?.count, none.rows[0]?.visible, none.rows[0]?.total], ["too-long", null, null]);
});

test("profiles chosen with no person: the profiles that grant the action are asked, so no `depends` where none does", async () => {
  const asked: string[] = [];
  const services = {
    profiles: {
      grant: async () => ({ granted: false, profileIds: [] }),
      grantFor: async (q: { profileIds: string[]; table: string; action: string }) => {
        asked.push(`${q.table}.${q.action}:${q.profileIds.join()}`);
        return q.table === "orders" && q.action === "create"
          ? { granted: true, profileIds: ["p_seller"] }
          : { granted: false, profileIds: [] };
      },
    },
  };
  const { rows } = await simulatePermissions(parse(base), services, { role: "r_mgr", profiles: ["p_seller"] });
  const orders = row(rows, "orders");
  // The role decides read and update (granted) and delete (denied); create is left to the profiles.
  assert.deepEqual(orders.actions, { read: "yes", create: "yes", update: "yes", delete: "no" });
  assert.equal(orders.from?.create, "p_seller");
  assert.deepEqual(row(rows, "clients").actions, { read: "no", create: "no", update: "no", delete: "no" });
  assert.ok(asked.includes("orders.create:p_seller"));
  assert.ok(!asked.some((q) => q.startsWith("orders.delete")), "a refusal of the role is not asked of the profiles");
});

test("profiles chosen with a service that cannot answer for chosen profiles: still `depends`", async () => {
  const services = { profiles: { grant: async () => ({ granted: false, profileIds: [] }) } };
  const { rows } = await simulatePermissions(parse(base), services, { role: "r_mgr", profiles: ["p_seller"] });
  assert.equal(row(rows, "orders").actions.create, "depends");
});
