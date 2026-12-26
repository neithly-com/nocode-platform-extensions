import { defineTable } from "@repo/extension-sdk";
import { snakeCase, text, timestamp } from "drizzle-orm/pg-core";

/** What was done once in this environment, so that it is never done twice. */
export const permissionsDone = defineTable(
  snakeCase.table("permissions_done", {
    name: text().primaryKey(),
    doneAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  }),
);
