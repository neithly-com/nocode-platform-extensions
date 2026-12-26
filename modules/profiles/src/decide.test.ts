import assert from "node:assert/strict";
import { test } from "node:test";

import { decide } from "./decide.ts";

test("the role allows: the profiles are not asked", () => {
  assert.equal(decide("allow", [false]), true);
});

test("the role denies: no profile can open it", () => {
  assert.equal(decide("deny", [true, true]), false);
});

test("the role writes nothing: one profile that grants opens it", () => {
  assert.equal(decide(undefined, [false, true]), true);
});

test("several profiles add up: the right of any one of them counts", () => {
  assert.equal(decide(undefined, [true, false]), true);
  assert.equal(decide(undefined, [false, false]), false);
});

test("nothing written anywhere is a refusal", () => {
  assert.equal(decide(undefined, []), false);
});

test("taking a profile away, or removing the extension, never opens a right", () => {
  const roles = ["allow", "deny", undefined] as const;
  const sets = [[], [true], [false], [true, false], [true, true]];
  for (const role of roles) {
    for (const set of sets) {
      const before = decide(role, set);
      for (let drop = 0; drop < set.length; drop++) {
        const after = decide(role, set.filter((_, i) => i !== drop));
        assert.equal(after && !before, false, `role ${role}, ${set}: dropping ${drop} opened a right`);
      }
      assert.equal(decide(role, []) && !before, false);
    }
  }
});
