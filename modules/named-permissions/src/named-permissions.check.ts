import { defineCheck } from "@repo/extension-sdk";

import { callsWithoutRow, checkRules, unknownPermissions } from "./check";
import { parseRules } from "./rules";

const FILE = "packages/neithly-com--named-permissions/data/named-permissions.json";
const ROLES_FILE = "packages/neithly-com--permissions/data/permissions.json";
const PROFILES_FILE = "packages/neithly-com--profiles/data/profiles.json";
const SCOPE_FILE = "packages/neithly-com--scope/data/scope.json";

/** A name written as the code of the project calls it: `@Requires("a.b")`, `can("a.b", …)`. */
const REQUIRES = /@Requires\(\s*(?:"([a-z][a-z0-9_.]*)"|\{[^)]*?\})\s*(,[^)]*)?\)/g;
const CALLS = /\b(?:assertCan|can)\(\s*"([a-z][a-z0-9_.]*)"\s*,\s*([^)]*)\)/g;
const NAMES_IN_OBJECT = /"([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)"/g;

const json = (text: string | undefined): Record<string, unknown> | undefined => {
  if (text === undefined) return undefined;
  try {
    const value = JSON.parse(text) as unknown;
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

const idsOf = (list: unknown): string[] | undefined =>
  Array.isArray(list)
    ? list.flatMap((each) => (typeof (each as { id?: unknown })?.id === "string" ? [(each as { id: string }).id] : []))
    : undefined;

/**
 * The check of the rules of this extension, run with the checks of the project (ADR 0092): a role,
 * a profile or a table the rules point at that is gone, a scope with no Scope extension, a name the
 * code asks for that no permission defines, and a limited permission asked for with no row. Reading
 * the code is by pattern, so what it cannot see (a name held in a variable) is not reported.
 */
export default defineCheck({
  name: "named-permissions",
  async run(project) {
    const text = await project.read(FILE);
    if (text === undefined) return [];
    let rules;
    try {
      rules = parseRules(text);
    } catch (error) {
      return [{ file: FILE, message: (error as Error).message }];
    }
    const problems: { file: string; path?: string; message: string }[] = [];

    const core = json(await project.read(ROLES_FILE));
    const profilesFile = json(await project.read(PROFILES_FILE));
    const tables = Array.isArray(core?.tables) ? (core.tables as string[]) : [];
    for (const message of checkRules(rules, {
      roleIds: idsOf(core?.roles) ?? [],
      ...(profilesFile === undefined ? {} : { profileIds: idsOf(profilesFile.profiles) ?? [] }),
      tables,
      scopeInstalled: (await project.read(SCOPE_FILE)) !== undefined,
    })) {
      problems.push({ file: FILE, message });
    }

    const used: string[] = [];
    const calls: { name: string; hasId: boolean }[] = [];
    for (const path of await project.list("apps/")) {
      if (!path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
      const code = await project.read(path);
      if (code === undefined) continue;
      for (const match of code.matchAll(REQUIRES)) {
        const options = match[2] ?? "";
        const names = match[1] === undefined ? [...match[0].matchAll(NAMES_IN_OBJECT)].map((m) => m[1]!) : [match[1]];
        for (const name of names) {
          used.push(name);
          calls.push({ name, hasId: options.includes("idParam") });
        }
      }
      for (const match of code.matchAll(CALLS)) {
        used.push(match[1]!);
        calls.push({ name: match[1]!, hasId: /\bid\b/.test(match[2] ?? "") });
      }
    }
    for (const name of unknownPermissions(rules, used)) {
      problems.push({ file: FILE, message: `The code asks for ${name}, which no permission defines: it refuses everyone` });
    }
    for (const name of callsWithoutRow(rules, calls)) {
      problems.push({
        file: FILE,
        message: `${name} is asked for with no row (no idParam, no id): a grant limited to some rows refuses it`,
      });
    }
    return problems;
  },
});
