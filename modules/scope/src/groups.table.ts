import { defineTable } from "@repo/extension-sdk";
import { type AnyPgColumn, index, snakeCase, text, timestamp } from "drizzle-orm/pg-core";

/** The groups, as a tree when the hierarchy is on. The id is text: it may be the value of a column. */
export const scopeGroups = defineTable(
  snakeCase.table(
    "scope_groups",
    {
      id: text().primaryKey(),
      name: text().notNull(),
      /** Null for a root. Restrict: a group with sub-groups is not deleted from under them. */
      parentId: text().references((): AnyPgColumn => scopeGroups.id, { onDelete: "restrict" }),
      createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [index().on(table.parentId)],
  ),
);
