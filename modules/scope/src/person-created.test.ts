import assert from "node:assert/strict";
import test from "node:test";

import "../../../scripts/provider-stubs.ts";

test("a person made again has what was kept under their id cleared", async () => {
  const { default: hook } = await import("./person-created.hook.ts");
  assert.equal(hook.at, "api.person-created@1");
  let deleted = 0;
  const db = { delete: () => ({ where: async () => void (deleted += 1) }) };
  await hook.run({ id: "ada", provider: "basic", name: null }, { services: { db } } as never);
  assert.equal(deleted, 1);
});
