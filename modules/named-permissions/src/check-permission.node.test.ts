import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";

const dir = mkdtempSync(join(tmpdir(), "named-permissions-"));
const file = join(dir, "named-permissions.json");
writeFileSync(
  file,
  JSON.stringify({
    version: 1,
    permissions: [
      { id: "p1", name: "orders.cancel", table: "orders" },
      { id: "p2", name: "invoices.export" },
    ],
    roles: { r_manager: { p2: "all", p1: "own" } },
    profiles: {},
  }),
);
process.env.NAMED_PERMISSIONS_FILE = file;

const node = (await import("./check-permission.node.ts")).default as unknown as {
  run: (input: Record<string, unknown>, context: { services: Record<string, unknown> }) => Promise<unknown>;
};

const queries: unknown[] = [];
const services = (rows: unknown[]) => ({
  db: { $client: { query: async (text: string, values: unknown[]) => (queries.push({ text, values }), { rows }) } },
  permissions: {
    roleRefOf: async (id: string) => (id === "ada" ? { id: "r_manager", bypass: false } : null),
  },
});

test("the block answers whether the person holds the permission", async () => {
  const context = { services: services([]) };
  assert.deepEqual(await node.run({ user: "ada", permission: "invoices.export" }, context), { allowed: true });
  assert.deepEqual(await node.run({ user: "bob", permission: "invoices.export" }, context), { allowed: false });
});

test("an unknown permission answers no", async () => {
  const context = { services: services([]) };
  assert.deepEqual(await node.run({ user: "ada", permission: "orders.destroy" }, context), { allowed: false });
});

test("with required on, a person without it stops the run with a 403", async () => {
  const context = { services: services([]) };
  await assert.rejects(
    node.run({ user: "bob", permission: "invoices.export", required: true }, context),
    (error: Error & { status?: number }) => error.status === 403,
  );
  assert.deepEqual(await node.run({ user: "ada", permission: "invoices.export", required: true }, context), {
    allowed: true,
  });
});

test("a scoped permission with no Scope installed refuses, and reads no row", async () => {
  queries.length = 0;
  const context = { services: services([{ one: 1 }]) };
  assert.deepEqual(await node.run({ user: "ada", permission: "orders.cancel", id: "o1" }, context), {
    allowed: false,
  });
  assert.equal(queries.length, 0);
});

test("with Scope, the row is read once by its key", async () => {
  queries.length = 0;
  const context = {
    services: {
      ...services([{ one: 1 }]),
      scope: { filterFor: ({ userId }: { userId: string }) => ({ kind: "own", column: "owner_id", userId }) },
    },
  };
  assert.deepEqual(await node.run({ user: "ada", permission: "orders.cancel", id: "o1" }, context), {
    allowed: true,
  });
  assert.equal(queries.length, 1);
});

test("with anyRow, a menu learns the person holds it over some rows without a row", async () => {
  const context = {
    services: {
      ...services([]),
      scope: { filterFor: ({ userId }: { userId: string }) => ({ kind: "own", column: "owner_id", userId }) },
    },
  };
  assert.deepEqual(await node.run({ user: "ada", permission: "orders.cancel", anyRow: true }, context), {
    allowed: true,
  });
  assert.deepEqual(await node.run({ user: "ada", permission: "orders.cancel" }, context), { allowed: false });
});

test("the row query is one parameterised read by primary key", async () => {
  queries.length = 0;
  const context = {
    services: {
      db: { $client: { query: async (text: string, values: unknown[]) => (queries.push({ text, values }), { rows: [{ one: 1 }] }) } },
      permissions: { roleRefOf: async () => ({ id: "r_manager", bypass: false }) },
      scope: { filterFor: ({ userId }: { userId: string }) => ({ kind: "own", column: "owner_id", userId }) },
    },
  };
  assert.deepEqual(await node.run({ user: "ada", permission: "orders.cancel", id: "o1" }, context), { allowed: true });
  const [asked] = queries as { text: string; values: unknown[] }[];
  assert.match(asked!.text, /^select 1 from "orders" where "orders"\.id = \$1 and "orders"\."owner_id" = \$2 limit 1$/);
  assert.deepEqual(asked!.values, ["o1", "ada"]);
});
