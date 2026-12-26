import { defineProvider } from "@repo/extension-sdk";

import { type Services, accessSafely } from "./access";
import { dbOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import type { Action } from "./permissions-file";
import { permissionsData } from "./permissions-data";
import { ADMIN_ID } from "./permissions-file";
import { roleRefOf } from "./role-of";

const PROFILES = "neithly-com--profiles";
const SCOPE = "neithly-com--scope";

/**
 * What the core lends the blocks, the routes and the free functions of the project: one answer to
 * « can this person do this on this table, and on which rows », combining the role, the profiles
 * and the scope (ADR 0092). The other extensions are read when it is called, through the registry,
 * and only those that are installed: one that is installed and fails throws, and the caller refuses.
 */
export default defineProvider({
  kind: "service",
  name: "permissions",
  build: (context) => ({
    /**
     * The role of a person by its id, and whether it is the Admin of the application: for the
     * extensions that give a profile and must read the role of the caller and of the receiver.
     */
    async roleIdOf(userId: string) {
      const role = await roleRefOf(permissionsData(), drizzleStore(dbOf(context)), userId);
      return role ? { id: role.id, isAdmin: role.id === ADMIN_ID } : null;
    },
    async access(userId: string, table: string, action: Action) {
      try {
        const file = permissionsData();
        const role = await roleRefOf(file, drizzleStore(dbOf(context)), userId);
        // `use` throws for an extension that is installed and not declared, or whose service
        // failed: the right closes (ADR 0092), and `accessSafely` says why in the logs.
        const services: Services = {
          profiles: context.use(PROFILES) as Services["profiles"],
          scope: context.use(SCOPE) as Services["scope"],
        };
        return await accessSafely(file, role, services, userId, table, action);
      } catch (error) {
        console.error(`Permissions: a right is refused (${error instanceof Error ? error.message : String(error)})`);
        return { allowed: false as const, reason: "The rights could not be read" };
      }
    },
  }),
});
