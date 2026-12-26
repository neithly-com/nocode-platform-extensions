import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// What the tool wires into a project is found by the suffix of a file (`*.provider.ts`, `*.hook.ts`…),
// never by what the file says. A file that defines one under another name (`profiles.service.ts`) is
// copied and never wired: the project builds, and the feature is silently absent. The check of the
// tool cannot see it, since a plan built from the sources lists only what the suffix names.
const DEFINES: Record<string, string> = {
  "defineProvider(": ".provider.ts",
  "defineNode(": ".node.ts",
  "defineHook(": ".hook.ts",
  "defineRoute(": ".route.ts",
  "defineTable(": ".table.ts",
  "defineCheck(": ".check.ts",
};

const modules = readdirSync("modules", { withFileTypes: true }).filter((entry) => entry.isDirectory());

for (const module of modules) {
  const src = join("modules", module.name, "src");
  let files: string[];
  try {
    files = readdirSync(src).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  } catch {
    continue;
  }
  test(`${module.name}: a file that defines a contribution has the suffix that wires it`, () => {
    for (const name of files) {
      const text = readFileSync(join(src, name), "utf8");
      for (const [call, suffix] of Object.entries(DEFINES)) {
        if (text.includes(`export default ${call}`)) {
          assert.ok(name.endsWith(suffix), `${src}/${name} calls ${call}…) but does not end with ${suffix}: the tool would not wire it`);
        }
      }
    }
  });
}
