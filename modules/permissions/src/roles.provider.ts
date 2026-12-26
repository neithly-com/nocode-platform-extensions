import { defineProvider } from "@repo/extension-sdk";

import { dbOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { permissionsData } from "./permissions-data";
import { giveRole, roleOf, roleRefOf } from "./role-of";

/**
 * Says which role a person has, at each call: a role given or taken away counts at once. An error
 * is not caught here: the application takes it as no role, which closes and never opens.
 */
export default defineProvider({
  kind: "roles",
  name: "permissions",
  roleOf: (userId, context) => roleOf(permissionsData(), drizzleStore(dbOf(context)), userId),
  roleRefOf: (userId, context) => roleRefOf(permissionsData(), drizzleStore(dbOf(context)), userId),
  setRole: (userId, role, context) =>
    giveRole(permissionsData(), drizzleStore(dbOf(context)), userId, role),
});
