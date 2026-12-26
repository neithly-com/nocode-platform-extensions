import { defineTable } from "@repo/extension-sdk";
import { index, primaryKey, smallint, snakeCase, text } from "drizzle-orm/pg-core";

/**
 * Every pair "ancestor, descendant" of the tree, with the distance between them (0 for a group and
 * itself). The groups a person sees at n+x are read here with one indexed query, never by a recursion
 * at each request, which measured three times slower. The package keeps it: `rebuildPaths`.
 */
export const scopeGroupPaths = defineTable(
  snakeCase.table(
    "scope_group_paths",
    {
      ancestorId: text().notNull(),
      groupId: text().notNull(),
      depth: smallint().notNull(),
    },
    (table) => [
      primaryKey({ columns: [table.ancestorId, table.groupId] }),
      // Downwards (n+x): from the ancestor. Upwards (n-x): from the descendant.
      index().on(table.ancestorId, table.depth),
      index().on(table.groupId, table.depth),
    ],
  ),
);
