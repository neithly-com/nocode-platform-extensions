import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";

const check = (await import("./named-permissions.check.ts")).default as unknown as {
  run(project: { read(path: string): Promise<string | undefined>; list(prefix: string): Promise<string[]> }): Promise<{ file: string; message: string }[]>;
};

const NAMED = "packages/neithly-com--named-permissions/data/named-permissions.json";
const project = (files: Record<string, string>) => ({
  read: async (path: string) => files[path],
  list: async (prefix: string) => Object.keys(files).filter((path) => path.startsWith(prefix)).sort(),
});

const core = JSON.stringify({
  tables: ["orders"],
  roles: [
    { id: "r_admin", name: "Admin" },
    { id: "r_mgr", name: "Manager" },
  ],
});
const rules = (extra: object) =>
  JSON.stringify({
    version: 1,
    permissions: [
      { id: "p1", name: "orders.cancel", table: "orders" },
      { id: "p2", name: "payments.refund" },
    ],
    roles: { r_mgr: { p1: "own", p2: "all" } },
    profiles: {},
    ...extra,
  });
const SCOPE = { "packages/neithly-com--scope/data/scope.json": "{}" };

test("a sound project has nothing to report", async () => {
  const problems = await check.run(
    project({
      [NAMED]: rules({}),
      "packages/neithly-com--permissions/data/permissions.json": core,
      ...SCOPE,
      "apps/api/src/orders.controller.ts": `@Requires("orders.cancel", { idParam: "id" })\n@Requires("payments.refund")\nawait can("orders.cancel", user, { id })`,
    }),
  );
  assert.deepEqual(problems, []);
});

test("a wrong project is told what is wrong, once for each", async () => {
  const problems = await check.run(
    project({
      [NAMED]: rules({ roles: { r_gone: { p2: "all" }, r_mgr: { p1: "own" } } }),
      "packages/neithly-com--permissions/data/permissions.json": core,
      "apps/api/src/orders.controller.ts": `@Requires("orders.cancel")\n@Requires("orders.explode")\nawait can("orders.cancel", user)`,
    }),
  );
  const said = problems.map((each) => each.message).join("\n");
  assert.match(said, /role r_gone no longer exists/);
  assert.match(said, /orders\.cancel for the role r_mgr has the scope own, which needs the Scope extension/);
  assert.match(said, /orders\.explode, which no permission defines/);
  assert.match(said, /orders\.cancel is asked for with no row/);
  assert.equal(problems.every((each) => each.file === NAMED), true);
});

test("a file of rules that cannot be read is one problem, not a crash", async () => {
  const problems = await check.run(project({ [NAMED]: "{ nope" }));
  assert.equal(problems.length, 1);
  assert.match(problems[0]!.message, /not valid JSON/);
});

test("with no rules file the extension is not in the project, nothing to say", async () => {
  assert.deepEqual(await check.run(project({})), []);
});
