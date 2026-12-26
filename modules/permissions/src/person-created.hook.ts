import { defineHook } from "@repo/extension-sdk";

import { dbOf } from "./context";
import { drizzleStore } from "./drizzle-store";

/**
 * A person made again (their row was deleted and the sign-in gave the same id) takes back no role:
 * the one kept under that id is cleared as the application makes them, before their call goes on.
 * An error is not caught: the application then does not make the person, and the next call tries again.
 */
export default defineHook({
  at: "api.person-created@1",
  run: (person, context) => drizzleStore(dbOf(context)).writeRoleId(person.id, null),
});
