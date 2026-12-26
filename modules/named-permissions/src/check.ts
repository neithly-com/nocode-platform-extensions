import type { NamedRules } from "./rules";

/** What the project knows that the rules point at. */
export interface Known {
  roleIds: readonly string[];
  profileIds?: readonly string[];
  tables: readonly string[];
  /** False without the Scope extension. */
  scopeInstalled: boolean;
}

/**
 * What `check` of the project reports about the rules, as sentences: nothing here stops the
 * application, since the rules already close on their own, but each one is something the author
 * meant otherwise.
 */
export function checkRules(rules: NamedRules, known: Known): string[] {
  const problems: string[] = [];
  const names = (permissionId: string) =>
    rules.permissions.find((each) => each.id === permissionId)?.name ?? permissionId;
  for (const permission of rules.permissions) {
    if (permission.table !== undefined && !known.tables.includes(permission.table)) {
      problems.push(`${permission.name}: the table ${permission.table} does not exist`);
    }
  }
  const holders = [
    ["role", rules.roles, known.roleIds],
    ["profile", rules.profiles, known.profileIds],
  ] as const;
  for (const [kind, section, exist] of holders) {
    for (const [holder, grants] of Object.entries(section)) {
      if (exist !== undefined && !exist.includes(holder)) {
        problems.push(`The ${kind} ${holder} no longer exists: its grants are ignored`);
      }
      for (const [permissionId, grant] of Object.entries(grants)) {
        const scope = grant;
        if (scope !== undefined && scope !== "all" && scope !== "none" && scope !== "denied" && !known.scopeInstalled) {
          problems.push(
            `${names(permissionId)} for the ${kind} ${holder} has the scope ${scope}, which needs the Scope extension: it refuses until it is installed`,
          );
        }
      }
    }
  }
  if (known.profileIds === undefined && Object.keys(rules.profiles).length > 0) {
    problems.push("Grants to profiles are written, but the Profiles extension is not installed");
  }
  return problems;
}

/** The names the code asks for that no permission defines: they refuse everyone. */
export function unknownPermissions(rules: NamedRules, used: readonly string[]): string[] {
  const defined = new Set(rules.permissions.map((each) => each.name));
  return [...new Set(used)].filter((name) => !defined.has(name)).sort();
}

/**
 * The calls `can(name, user)` with no `{ id }`, and the routes `@Requires(name)` with no `idParam`,
 * on a permission that has a table: a grant limited to some rows refuses them, so the author meant
 * `canSome` or forgot the id. Reported by name, sorted, once.
 */
export function callsWithoutRow(
  rules: NamedRules,
  calls: readonly { name: string; hasId: boolean }[],
): string[] {
  const withTable = new Set(
    rules.permissions.filter((each) => each.table !== undefined).map((each) => each.name),
  );
  return [...new Set(calls.filter((c) => !c.hasId && withTable.has(c.name)).map((c) => c.name))].sort();
}
