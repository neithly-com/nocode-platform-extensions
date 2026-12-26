import { defineTable } from "@repo/extension-sdk";
import { snakeCase, text, timestamp } from "drizzle-orm/pg-core";

/**
 * The one role of a person, by the id the sign-in module gave them (`auth_users.id`). The role is
 * its stable id in `data/permissions.json`, never its name: a rename loses no one. No foreign key:
 * the roles are a file, which can change from one environment to the next.
 */
export const permissionsUserRoles = defineTable(
  snakeCase.table("permissions_user_roles", {
    userId: text().primaryKey(),
    roleId: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  }),
);
