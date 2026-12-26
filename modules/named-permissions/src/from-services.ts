import { rulesOnce } from "./context";
import type { Subject } from "./decide";
import type { NamedRules } from "./rules";
import type { ScopeFilter, ScopeSource } from "./scope";
import { createNamedPermissions } from "./service";

/**
 * What the sibling extensions lend, by name, in the services of the application. Each is optional:
 * the extension works with the Permissions core alone, and gets scopes and profiles as they come.
 */
interface Services {
  /**
   * The pool of the app (`$client` of the Drizzle database, node-postgres): the row check is one
   * parameterised query by primary key. It does not go through Drizzle, so this package imports
   * nothing from it: a plan cannot add a dependency, and a module with no table has none.
   */
  db: { $client: { query(text: string, values: unknown[]): Promise<{ rows: unknown[] }> } };
  /** Permissions core: the role of a person by stable id, and whether Admin passes every rule. */
  permissions?: { roleRefOf(userId: string): Promise<{ id: string; bypass: boolean } | null> };
  /** Profiles: the ids of the profiles a person holds. */
  profiles?: { profileIdsOf(userId: string, roleId: string | null): Promise<string[]> };
  /** Scope. */
  scope?: ScopeSource;
}

/** A table or column name as SQL: a plain name, or nothing (never a quoted string from a file). */
const NAME = /^[a-z_][a-z0-9_]*$/;
const quote = (name: string) => {
  if (!NAME.test(name)) throw new Error("Named permissions: " + name + " is not a table or column name");
  return '"' + name + '"';
};

/**
 * A filter as a SQL condition on `table`, its values as `$n` parameters pushed on `values`: `none` is
 * false, so a filter that fails closes. Names are checked, values are never put in the text.
 */
export function filterToSql(table: string, filter: ScopeFilter, values: unknown[]): string {
  const column = (name: string) => quote(table) + "." + quote(name);
  const param = (value: unknown) => "$" + values.push(value);
  switch (filter.kind) {
    case "all":
      return "true";
    case "none":
      return "false";
    case "own":
      return column(filter.column) + " = " + param(filter.userId);
    case "group":
      return filter.groups.length === 0
        ? "false"
        : column(filter.column) + " in (" + filter.groups.map(param).join(", ") + ")";
    case "any":
      return "(" + filter.of.map((each) => filterToSql(table, each, values)).join(" or ") + ")";
  }
}

/**
 * The functions for an application, from its services. No core, no role: `subjectOf` answers a
 * person with no role and no profile, so only a grant to nobody remains and everything refuses.
 */
export function namedPermissionsOf(services: Record<string, unknown>, rules?: () => NamedRules) {
  const { db, permissions, profiles, scope } = services as unknown as Services;
  return createNamedPermissions({
    rules: rules ?? rulesOnce,
    scope,
    async subjectOf(userId): Promise<Subject> {
      // The role first: Profiles counts a profile only when it is open to the role of the person.
      const role = (await permissions?.roleRefOf(userId)) ?? null;
      const profileIds = (await profiles?.profileIdsOf(userId, role?.id ?? null)) ?? [];
      return { role, profileIds };
    },
    async rowInScope(table, id, filter) {
      // One query by primary key, 0.1 ms measured (maquettes/permissions/v3).
      const values: unknown[] = [id];
      const result = await db.$client.query(
        "select 1 from " + quote(table) + " where " + quote(table) + ".id = $1 and " + filterToSql(table, filter, values) + " limit 1",
        values,
      );
      return result.rows.length > 0;
    },
  });
}
