import { defineTable } from "@repo/extension-sdk";
import { index, primaryKey, snakeCase, text } from "drizzle-orm/pg-core";

/** The groups of a person, with the source `table`: by the id the sign-in module gave them. */
export const scopeUserGroups = defineTable(
  snakeCase.table(
    "scope_user_groups",
    {
      userId: text().notNull(),
      groupId: text().notNull(),
    },
    (table) => [primaryKey({ columns: [table.userId, table.groupId] }), index().on(table.groupId)],
  ),
);
