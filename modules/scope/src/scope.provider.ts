import { defineProvider } from "@repo/extension-sdk";

import { dbOf } from "./context";
import { warnMissingIndexes } from "./index-check";
import { drizzleStore } from "./drizzle-store";
import { decideForGroup, kindOf } from "./resolve";
import { filterServiceFor, resolverFor } from "./scope";
import { scopeData } from "./scope-data";

/**
 * The service of Scope, lent to the core under `neithly-com--scope` (`api.services@1`): which rows a
 * person reaches for a table and an action. The core asks it once the right is granted and builds the
 * SQL filter from the answer. An invalid file throws: the core takes it as closed and never opens.
 */
export default defineProvider({
  kind: "service",
  name: "scope",
  build: (context) => {
    const db = dbOf(context);
    // In production only: Dev and the tests have small tables, and the estimate is the database's.
    if (process.env.NODE_ENV === "production") {
      void warnMissingIndexes(db, scopeData(), (message) => console.warn(message));
    }
    return {
      scopeOf: async (question: Parameters<ReturnType<typeof resolverFor>>[0] & { grantedBy?: unknown }) => {
        const settings = scopeData();
        return resolverFor(db, settings)(question);
      },
      // For the simulation: what limits an action for a role and profiles, with no person.
      scopeKindOf: async (question: {
        roleId: string | null;
        profileIds: readonly string[];
        table: string;
        action: "read" | "create" | "update" | "delete";
      }) => kindOf(drizzleStore(db, scopeData()), question),
      // For the simulation: the rows of a whole group, by the same rules as a person.
      scopeOfGroup: async (question: {
        groupId: string;
        roleId: string | null;
        profileIds: readonly string[];
        table: string;
        action: "read" | "create" | "update" | "delete";
      }) => decideForGroup(drizzleStore(db, scopeData()), question),
      // For the named permissions, which hold their own scope codes.
      filterFor: async (question: { userId: string; table: string; scope: string }) => {
        const settings = scopeData();
        return filterServiceFor(db, settings)(question);
      },
    };
  },
});
