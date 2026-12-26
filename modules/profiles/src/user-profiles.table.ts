import { defineTable } from "@repo/extension-sdk";
import { primaryKey, snakeCase, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Who has which profile: the only thing of this extension in the database. The profiles and their
 * rights are the file `data/profiles.json`, versioned with the project. A profile is held by its id, never its name:
 * if it leaves the file, the row stays, gives nothing, and comes back if the profile does.
 */
export const profilesUserProfiles = defineTable(
  snakeCase.table(
    "profiles_user_profiles",
    {
      userId: text().notNull(),
      profileId: text().notNull(),
      createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [primaryKey({ columns: [table.userId, table.profileId] })],
  ),
);
