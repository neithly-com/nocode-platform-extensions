import { and, eq, inArray, or, getTableColumns, getTableName, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";

import type { Db } from "./context";
import { drizzleStore } from "./drizzle-store";
import { allowsRow, type Decision, decide, decideCode, type Question } from "./resolve";
import { parseCode, type ScopeSettings } from "./settings";

const columnOf = (table: AnyPgTable, name: string): AnyPgColumn => {
  const found = Object.values(getTableColumns(table)).find((column) => column.name === name);
  // A column that is not there closes the query rather than breaking it: the rule cannot apply.
  if (found === undefined) throw new Error(`Scope: ${getTableName(table)} has no column ${name}`);
  return found;
};

/** The condition a decision puts on a table: add it to the `where` of a read, an update or a delete. */
export function conditionOf(table: AnyPgTable, decision: Decision): SQL {
  switch (decision.kind) {
    case "all":
      return sql`true`;
    case "none":
      return sql`false`;
    case "own":
      return eq(columnOf(table, decision.column), decision.userId);
    case "group":
      return inArray(columnOf(table, decision.column), [...decision.groups]);
    case "any":
      return or(...decision.of.map((one) => conditionOf(table, one)))!;
  }
}

/**
 * The hook `permissions.scope@1` the core asks (ADR 0092): what the person reaches of the table for
 * this action. The core works out `bypass` and the role, and builds `scoped`, `inScope` and `canWrite`
 * over the answer with the two helpers below.
 */
export function resolverFor(db: Db, settings: ScopeSettings) {
  const store = drizzleStore(db, settings);
  return (question: Question) => decide(store, question);
}

/**
 * The service `scope.filterFor({ userId, table, scope })` for the other extensions: the rows a person
 * reaches under a scope code, whatever role or profile gave it. Closed when the code is not one.
 */
export function filterServiceFor(db: Db, settings: ScopeSettings) {
  const store = drizzleStore(db, settings);
  return (question: { userId: string; table: string; scope: string }) =>
    decideCode(store, { userId: question.userId, table: question.table, code: question.scope }, parseCode);
}

/** Whether one row is in the decision: one query by primary key, with its condition. */
export async function rowInDecision(db: Db, table: AnyPgTable, decision: Decision, id: string | number) {
  if (decision.kind === "all") return true;
  if (decision.kind === "none") return false;
  const key = Object.values(getTableColumns(table)).find((column) => column.primary);
  if (key === undefined) throw new Error(`Scope: ${getTableName(table)} has no primary key`);
  const [row] = await db
    .select({ one: sql<number>`1` })
    .from(table)
    .where(and(eq(key, id), conditionOf(table, decision)))
    .limit(1);
  return row !== undefined;
}

/**
 * Whether the values of a row to create, or the new values of one that changes, are inside the
 * decision. Values are named as the columns are in the code. An update that does not touch the
 * column that says whose a row is leaves the row where it was, which the condition of the update
 * already checked.
 */
export function valuesInDecision(
  table: AnyPgTable,
  decision: Decision,
  action: "create" | "update",
  values: Record<string, unknown>,
): boolean {
  if (decision.kind === "all" || decision.kind === "none") return decision.kind === "all";
  // Several profiles add up: one of them is enough.
  if (decision.kind === "any") return decision.of.some((one) => valuesInDecision(table, one, action, values));
  const byName: Record<string, unknown> = {};
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    if (key in values) byName[column.name] = values[key];
  }
  if (action === "update" && !(decision.column in byName)) return true;
  return allowsRow(decision, byName);
}
