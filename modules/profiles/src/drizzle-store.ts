import { and, eq } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase } from "drizzle-orm/pg-core";

import type { ProfileHolders } from "./profiles-file";
import type { ProfilesStore } from "./profiles-of";
import { profilesUserProfiles } from "./user-profiles.table";

type Db = PgAsyncDatabase<NodePgQueryResultHKT>;

/** Who has which profile. Which profiles exist is the file `data/profiles.json`, not the database. */
export const drizzleStore = (db: Db): ProfilesStore & ProfileHolders => ({
  async profileIdsOf(userId) {
    const rows = await db
      .select({ id: profilesUserProfiles.profileId })
      .from(profilesUserProfiles)
      .where(eq(profilesUserProfiles.userId, userId));
    return rows.map((row) => row.id);
  },
  async peopleOf(profileId) {
    const rows = await db
      .select({ userId: profilesUserProfiles.userId })
      .from(profilesUserProfiles)
      .where(eq(profilesUserProfiles.profileId, profileId));
    return rows.map((row) => row.userId);
  },
  async add(userId, profileId) {
    await db.insert(profilesUserProfiles).values({ userId, profileId }).onConflictDoNothing();
  },
  async remove(userId, profileId) {
    await db
      .delete(profilesUserProfiles)
      .where(and(eq(profilesUserProfiles.userId, userId), eq(profilesUserProfiles.profileId, profileId)));
  },
});
