import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../scripts/provider-stubs.ts";

const { PermissionRefused } = await import("./errors.ts");
const { refusalOf } = await import("./require-check.ts");

/** Holds some permissions; a limited one needs the id "o1". */
const service = (held: string[], limited: string[] = []) => ({
  assertCan: async (name: string, _who: unknown, options: { id?: string } = {}) => {
    if (!held.includes(name)) throw new PermissionRefused(403, `This needs the permission ${name}`);
    if (limited.includes(name) && options.id === undefined) throw new PermissionRefused(403, `${name} is limited: pass the id`);
    if (limited.includes(name) && options.id !== "o1") throw new PermissionRefused(404, "Not found");
  },
});
const ada = { id: "ada" };

test("one name, held: the route is let in", async () => {
  assert.equal(await refusalOf(service(["orders.cancel"]), "orders.cancel", ada), undefined);
});

test("any: one of several suffices; all: every one is needed", async () => {
  assert.equal(await refusalOf(service(["b.y"]), { any: ["a.x", "b.y"] }, ada), undefined);
  assert.equal(await refusalOf(service(["b.y"]), { all: ["a.x", "b.y"] }, ada), "This needs the permission a.x");
  assert.equal(await refusalOf(service(["a.x", "b.y"]), { all: ["a.x", "b.y"] }, ada), undefined);
});

test("without the permission, the route refuses with the sentence of the refusal", async () => {
  assert.equal(await refusalOf(service([]), "orders.cancel", ada), "This needs the permission orders.cancel");
});

test("a limited grant refuses a route that does not say where the id is", async () => {
  const limited = service(["orders.cancel"], ["orders.cancel"]);
  assert.match(String(await refusalOf(limited, "orders.cancel", ada)), /pass the id/);
  assert.equal(await refusalOf(limited, "orders.cancel", ada, "o1"), undefined);
  assert.equal(await refusalOf(limited, "orders.cancel", ada, "o2"), 404);
});

test("without a caller the route answers 401", async () => {
  assert.equal(await refusalOf(service(["orders.cancel"]), "orders.cancel", undefined), 401);
});

test("without the extension's service, or with an empty list, everyone is refused", async () => {
  assert.equal(await refusalOf(undefined, "orders.cancel", ada), 403);
  assert.equal(await refusalOf(service(["x.y"]), { any: [] as unknown as [string] }, ada), 403);
});

test("a failure to read the rules is an error, and lets nothing in", async () => {
  const broken = {
    assertCan: async () => {
      throw new Error("db down");
    },
  };
  await assert.rejects(refusalOf(broken, "orders.cancel", ada), /db down/);
});

test("a row out of reach answers 404 as assertCan does, a missing right 403", async () => {
  assert.equal(await refusalOf(service(["orders.cancel"], ["orders.cancel"]), "orders.cancel", ada, "o2"), 404);
  assert.equal(await refusalOf(service([]), "orders.cancel", ada, "o1"), "This needs the permission orders.cancel");
  // any: one limited permission that misses the row is a 404 even when another is simply not held
  assert.equal(await refusalOf(service(["b.y"], ["b.y"]), { any: ["a.x", "b.y"] }, ada, "o2"), 404);
  assert.equal(await refusalOf(service(["b.y"], ["b.y"]), { all: ["b.y", "a.x"] }, ada, "o2"), 404);
});
