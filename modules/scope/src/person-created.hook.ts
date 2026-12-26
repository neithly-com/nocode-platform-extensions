import { defineHook } from "@repo/extension-sdk";
import { eq } from "drizzle-orm";

import { dbOf } from "./context";
import { scopeUserGroups } from "./user-groups.table";

/**
 * A person made again (their row was deleted and the sign-in gave the same id) takes back the groups:
 * what was kept under that id is deleted as the application makes them. An error is not caught: the
 * application then does not make the person, and the next call tries again.
 */
export default defineHook({
  at: "api.person-created@1",
  run: async (person, context) => {
    await dbOf(context).delete(scopeUserGroups).where(eq(scopeUserGroups.userId, person.id));
  },
});
