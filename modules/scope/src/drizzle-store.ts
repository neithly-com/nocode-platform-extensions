import { and, eq, inArray, sql } from "drizzle-orm";

import { type Db } from "./context";
import { rowsOf } from "./rows";
import { scopeGroupPaths } from "./group-paths.table";
import { MAX_LEVELS } from "./groups";
import { assertIdentifier } from "./identifier";
import type { GroupStore } from "./resolve";
import { rulesOf, type GroupSettings, type ScopeSettings } from "./settings";
import { scopeUserGroups } from "./user-groups.table";

/** The rules come from `data/scope.json`, read once at start; the groups and their members from the database. */
export const drizzleStore = (db: Db, settings: ScopeSettings): GroupStore => ({
  protectedTable: (tableName) => settings.tables[tableName] ?? null,
  rulesOf: (who, tableName) => rulesOf(settings, who, tableName),

  async visibleGroups(userId, levels) {
    const { groups } = settings;
    if (groups.source === "none") return [];
    return expand(db, settings, await groupsOf(db, userId, groups), levels);
  },

  async expandGroups(groupIds, levels) {
    if (settings.groups.source === "none") return [];
    return expand(db, settings, [...groupIds], levels);
  },

  async membersOf(groupId) {
    const { groups } = settings;
    if (groups.source === "none") return [];
    if (groups.source === "table") {
      const rows = await db
        .select({ id: scopeUserGroups.userId })
        .from(scopeUserGroups)
        .where(eq(scopeUserGroups.groupId, groupId));
      return rows.map((row) => row.id);
    }
    const table = assertIdentifier(groups.peopleTable, "The table of the people");
    const idColumn = assertIdentifier(groups.peopleIdColumn, "The id column of the people");
    const groupColumn = assertIdentifier(groups.peopleGroupColumn, "The group column of the people");
    const result = await db.execute(sql`
      select ${sql.identifier(idColumn)}::text as id from ${sql.identifier(table)}
      where ${sql.identifier(groupColumn)}::text = ${groupId}`);
    return rowsOf<{ id: string }>(result).map((row) => row.id);
  },
});

/** The groups and the levels around them: one indexed read of the table of paths, never a recursion. */
async function expand(db: Db, settings: ScopeSettings, own: string[], levels: number): Promise<string[]> {
  if (own.length === 0 || levels === 0 || !settings.groups.hierarchical) return own;
  const reach = Math.min(Math.abs(levels), MAX_LEVELS);
  const rows =
    levels > 0
      ? await db
          .selectDistinct({ id: scopeGroupPaths.groupId })
          .from(scopeGroupPaths)
          .where(and(inArray(scopeGroupPaths.ancestorId, own), sql`${scopeGroupPaths.depth} <= ${reach}`))
      : await db
          .selectDistinct({ id: scopeGroupPaths.ancestorId })
          .from(scopeGroupPaths)
          .where(and(inArray(scopeGroupPaths.groupId, own), sql`${scopeGroupPaths.depth} <= ${reach}`));
  return [...new Set([...own, ...rows.map((row) => row.id)])];
}

/** The groups of a person themselves, from where the settings say they come from. */
async function groupsOf(
  db: Db,
  userId: string,
  config: GroupSettings,
): Promise<string[]> {
  if (config.source === "table") {
    const rows = await db
      .select({ id: scopeUserGroups.groupId })
      .from(scopeUserGroups)
      .where(eq(scopeUserGroups.userId, userId));
    return rows.map((row) => row.id);
  }
  const table = assertIdentifier(config.peopleTable, "The table of the people");
  const idColumn = assertIdentifier(config.peopleIdColumn, "The id column of the people");
  const groupColumn = assertIdentifier(config.peopleGroupColumn, "The group column of the people");
  const result = await db.execute(sql`
    select ${sql.identifier(groupColumn)}::text as id
    from ${sql.identifier(table)}
    where ${sql.identifier(idColumn)}::text = ${userId} and ${sql.identifier(groupColumn)} is not null`);
  return rowsOf<{ id: string }>(result).map((row) => row.id);
}
