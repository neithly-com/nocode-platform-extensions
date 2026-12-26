import { type SQL, eq, inArray } from "drizzle-orm";

import { type Access, type Scope, type Services, accessSafely } from "./access";
import type { Action, Permissions } from "./permissions-file";
import { type RolesStore, roleOf, roleRefOf } from "./role-of";

/** What the free functions need: the rules, the store of who has what, and the other extensions. */
export interface PermissionsDeps {
  file: () => Permissions;
  store: () => RolesStore;
  /** The services lent by the other extensions, by folder key; `undefined` when not installed. */
  services: () => Services;
}

/** A column of the table that the scope of a right names, by its name in the file of rules. */
export type ScopeColumns = Record<string, Parameters<typeof eq>[0]>;

/**
 * The free functions of the core, for the code of a project outside the workflows (ADR 0092). All
 * of them take the one answer of `accessSafely`, so a route, a block and a function never differ.
 */
export function buildPermissions(deps: PermissionsDeps) {
  const answer = async (userId: string, table: string, action: Action): Promise<Access> => {
    try {
      return await accessSafely(
        deps.file(),
        await roleRefOf(deps.file(), deps.store(), userId),
        deps.services(),
        userId,
        table,
        action,
      );
    } catch (error) {
      // The file, the store or the registry cannot be read: closed, with the reason in the logs.
      console.error(`Permissions: a right is refused (${error instanceof Error ? error.message : String(error)})`);
      return { allowed: false, reason: "The rights could not be read" };
    }
  };

  return {
    /** The answer in full: allowed or not, why, and which rows. */
    access: answer,
    /** `true` when the person may do the action on the table, on at least some rows. */
    async can(userId: string, table: string, action: Action): Promise<boolean> {
      return (await answer(userId, table, action)).allowed;
    },
    /** Throws a sentence when the person may not: for a function that must stop there. */
    async assertCan(userId: string, table: string, action: Action): Promise<void> {
      const access = await answer(userId, table, action);
      if (!access.allowed) throw new Error(access.reason);
    },
    /**
     * The condition to put in the `where` of a query so that it reaches only the rows of the scope:
     * `undefined` for all of them. Throws when the person may not do the action at all, so a
     * forgotten check never reads as « all rows ». `columns` gives the column each name of the
     * scope stands for.
     */
    async scoped(
      userId: string,
      table: string,
      action: Action,
      columns: ScopeColumns = {},
    ): Promise<SQL | undefined> {
      const access = await answer(userId, table, action);
      if (!access.allowed) throw new Error(access.reason);
      return conditionOf(access.scope, columns);
    },
    /** The name of the role the person has, or null. */
    roleOf: async (userId: string) => roleOf(deps.file(), deps.store(), userId),
    /** `true` when the person has the role of that name. */
    async hasRole(userId: string, name: string): Promise<boolean> {
      return (await roleOf(deps.file(), deps.store(), userId)) === name;
    },
  };
}

function conditionOf(scope: Scope, columns: ScopeColumns): SQL | undefined {
  if (scope.kind === "all") return undefined;
  const column = columns[scope.kind === "own" || scope.kind === "group" ? scope.column : ""];
  // A scope that names a column the caller did not give cannot be applied: refuse, never widen.
  if (!column) throw new Error(`The scope needs the column ${scope.kind === "none" ? "" : scope.column}`);
  if (scope.kind === "own") return eq(column, scope.userId);
  if (scope.kind === "group") return inArray(column, scope.groups);
  return undefined;
}
