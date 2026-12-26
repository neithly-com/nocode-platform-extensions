import type { Action, Permissions } from "./permissions-file";

/** Which rows a right reaches: what Scope says, or all of them when Scope is not installed. */
export type Scope =
  | { kind: "all" }
  | { kind: "none" }
  | { kind: "own"; column: string; userId: string }
  | { kind: "group"; column: string; groups: string[] };

/** The rows the members of a group reach under one rule, as Scope says it for the simulation. */
export type GroupRows =
  | { kind: "all" }
  | { kind: "none" }
  | { kind: "group"; column: string; groups: string[] }
  | { kind: "members"; column: string; userIds: string[] };

/** Who granted the right: the role, or the profiles whose grant counted (ADR 0092). */
export type GrantedBy = { by: "role" } | { by: "profiles"; profileIds: string[] };

/** What a person may do with a table: nothing, or an action over some rows. */
export type Access =
  | { allowed: false; reason: string }
  | { allowed: true; bypass: boolean; grantedBy: GrantedBy; scope: Scope };

/** What the core reads of the other extensions: `undefined` is "not installed". */
export type Services = {
  profiles?: {
    grant(question: {
      userId: string;
      roleId: string;
      table: string;
      action: Action;
    }): Promise<{ granted: boolean; profileIds: string[] }>;
    /**
     * For the simulation with no person: which of the profiles chosen by hand grant the action. A
     * Profiles older than this does not have it, and the simulation then says `depends`.
     */
    grantFor?(question: {
      profileIds: string[];
      roleId: string;
      table: string;
      action: Action;
    }): Promise<{ granted: boolean; profileIds: string[] }>;
  };
  scope?: {
    /**
     * For the simulation with nobody chosen: which scope narrows an action for a role and some
     * profiles chosen by hand, `all` or `none` when none does. A Scope older than this has no
     * such answer, and the simulation then leaves the scope unsaid.
     */
    scopeKindOf?(question: {
      roleId: string;
      profileIds: string[];
      table: string;
      action: Action;
    }): Promise<"all" | "group" | "own" | "none">;
    /**
     * For the simulation of a group: the rows the members of the group reach for an action. `group`
     * is exact (the rows of the group, its levels as the rule says); `members` is the most the
     * members' own rows could be: the rows whose owner column holds one of `userIds`.
     */
    scopeOfGroup?(question: {
      groupId: string;
      roleId: string;
      profileIds: string[];
      table: string;
      action: Action;
    }): Promise<
      | { kind: "all" }
      | { kind: "none" }
      | { kind: "group"; column: string; groups: string[] }
      | { kind: "members"; column: string; userIds: string[] }
      /** Several profiles with different scopes: the rows of any of them. */
      | { kind: "any"; of: readonly GroupRows[] }
    >;
    scopeOf(question: {
      userId: string;
      roleId: string;
      table: string;
      action: Action;
      grantedBy: GrantedBy;
    }): Promise<Scope>;
  };
};

const refused = (reason: string): Access => ({ allowed: false, reason });

/** An answer of a service that cannot be read closes the right, and says so in the logs (ADR 0092). */
const refusedBy = (reason: string): Access => {
  console.error(`Permissions: ${reason}: the right is refused`);
  return refused(reason);
};

const validGrant = (value: unknown): value is { granted: boolean; profileIds: string[] } => {
  const grant = value as { granted?: unknown; profileIds?: unknown } | null;
  return (
    typeof grant === "object" &&
    grant !== null &&
    typeof grant.granted === "boolean" &&
    Array.isArray(grant.profileIds) &&
    grant.profileIds.every((id) => typeof id === "string")
  );
};

const validScope = (value: unknown): value is Scope => {
  const scope = value as Record<string, unknown> | null;
  if (typeof scope !== "object" || scope === null) return false;
  if (scope.kind === "all" || scope.kind === "none") return true;
  if (scope.kind === "own") {
    return typeof scope.column === "string" && typeof scope.userId === "string";
  }
  if (scope.kind === "group") {
    return (
      typeof scope.column === "string" &&
      Array.isArray(scope.groups) &&
      scope.groups.every((group) => typeof group === "string")
    );
  }
  return false;
};

/**
 * Can this person do this action on this table, and on which rows (ADR 0092)? The one answer the
 * blocks, the routes and the free functions all take, so that the role, the profiles and the scope
 * are never combined twice, and differently.
 *
 * Every doubt closes: a person with no role, an error of a service that is installed (the caller
 * lets it throw, and the answer is a refusal), a scope that says none. The order is the rule:
 * Admin passes (with `adminBypass`); a table the file does not protect is not under it; the role
 * wins when it writes a verdict, and a denial is final; with none, the profiles decide, and their
 * scope is theirs; without a grant, no.
 */
export async function accessOf(
  file: Permissions,
  role: { id: string; bypass: boolean } | null,
  services: Services,
  userId: string,
  table: string,
  action: Action,
): Promise<Access> {
  if (!role) return refused("The person has no role");
  if (role.bypass) {
    return { allowed: true, bypass: true, grantedBy: { by: "role" }, scope: { kind: "all" } };
  }
  if (!file.tables.includes(table)) {
    return { allowed: true, bypass: false, grantedBy: { by: "role" }, scope: { kind: "all" } };
  }
  let grantedBy: GrantedBy;
  const verdict = file.rules[table]?.[role.id]?.[action];
  if (verdict === "denied") return refused(`The role refuses ${action} on ${table}`);
  if (verdict === "granted") grantedBy = { by: "role" };
  else {
    const asked = await services.profiles?.grant({ userId, roleId: role.id, table, action });
    if (asked !== undefined && !validGrant(asked)) {
      return refusedBy(`Profiles answered ${JSON.stringify(asked)}, which is not a grant`);
    }
    if (!asked?.granted) return refused(`No right to ${action} on ${table}`);
    grantedBy = { by: "profiles", profileIds: asked.profileIds };
  }
  if (file.scoped && !services.scope) {
    return refusedBy(
      "The rights were made to be narrowed by Scope, which is not installed: nothing opens (take scoped off in data/permissions.json to accept it)",
    );
  }
  const scope = services.scope
    ? await services.scope.scopeOf({ userId, roleId: role.id, table, action, grantedBy })
    : ({ kind: "all" } as const);
  if (!validScope(scope)) {
    return refusedBy(`Scope answered ${JSON.stringify(scope)}, which is not a scope`);
  }
  if (scope.kind === "none") return refused(`No row of ${table} is within the scope`);
  return { allowed: true, bypass: false, grantedBy, scope };
}

/**
 * `accessOf` that never throws: a service that is installed and cannot answer (down, invalid, or
 * the list of the extensions missing) closes the right, with the reason in the logs. What the
 * callers of the core take, so no failure ever reads as « all rows » (ADR 0092).
 */
export async function accessSafely(...asked: Parameters<typeof accessOf>): Promise<Access> {
  try {
    return await accessOf(...asked);
  } catch (error) {
    return refusedBy(`A service of the rights failed (${error instanceof Error ? error.message : String(error)})`);
  }
}
