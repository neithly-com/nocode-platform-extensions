import { sql, type SQL } from "drizzle-orm";

import type { Db } from "./context";
import { rowsOf } from "./rows";
import { assertIdentifier } from "./identifier";
import type { Decision } from "./resolve";

/** The condition of a decision on a table known by name only, as a block of a workflow knows it. */
function conditionByName(decision: Decision): SQL {
  switch (decision.kind) {
    case "all":
      return sql`true`;
    case "none":
      return sql`false`;
    case "own":
      return sql`${sql.identifier(assertIdentifier(decision.column, "column"))} = ${decision.userId}`;
    case "group":
      return decision.groups.length === 0
        ? sql`false`
        : sql`${sql.identifier(assertIdentifier(decision.column, "column"))} in (${sql.join(
            decision.groups.map((group) => sql`${group}`),
            sql`, `,
          )})`;
    case "any":
      return decision.of.length === 0
        ? sql`false`
        : sql`(${sql.join(decision.of.map(conditionByName), sql` or `)})`;
  }
}

/**
 * Whether the row `id` of a table, named as in the database, is in the decision: one query by primary
 * key. A table with no single primary key, or no such row, answers false: closed, never open.
 */
export async function rowInDecisionByName(db: Db, tableName: string, decision: Decision, id: string): Promise<boolean> {
  if (decision.kind === "none") return false;
  const table = assertIdentifier(tableName, "table");
  const keys = await db.execute(sql`
    select a.attname as name
    from pg_index i
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
    where i.indrelid = ${`public.${table}`}::regclass and i.indisprimary`);
  const rows = rowsOf<{ name: string }>(keys);
  if (rows.length !== 1) return false;
  const key = assertIdentifier(rows[0]!.name, "column");
  const found = await db.execute(sql`
    select 1 from ${sql.identifier(table)}
    where ${sql.identifier(key)}::text = ${id} and ${conditionByName(decision)} limit 1`);
  return rowsOf(found).length > 0;
}
