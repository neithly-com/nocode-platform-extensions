import { sql } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase } from "drizzle-orm/pg-core";

import type { Scope } from "./access";
import { rowsOf } from "./drizzle-store";
import type { RowCounter } from "./simulate";

type Db = PgAsyncDatabase<NodePgQueryResultHKT>;

/** A count that takes longer is stopped: the route of the tool gives 8 s to the whole simulation. */
const LIMIT_MS = 2500;

/** Postgres: the statement was cancelled by `statement_timeout`. */
const TIMEOUT = "57014";

const codeOf = (error: unknown): unknown => {
  const e = error as { code?: unknown; cause?: { code?: unknown } };
  return e.code ?? e.cause?.code;
};

/**
 * Counts the rows of the protected tables on the database of Dev, read only: each count is its own
 * transaction, read only, with a time limit, so a table that is too big says `too-long` (null)
 * instead of holding the route. The tables come from the rules and the column from Scope, both
 * quoted as identifiers; the column must also exist in the table, or the count is refused.
 * Nothing of the input of the simulation reaches a query.
 */
export function rowCounter(db: Db, tables: readonly string[], signal?: AbortSignal): RowCounter {
  const protectedTable = (table: string) => {
    if (!tables.includes(table)) throw new Error(`The table ${table} is not protected by the rules`);
    return sql.identifier(table);
  };
  const run = async (query: ReturnType<typeof sql>): Promise<number | null> => {
    if (signal?.aborted) return null;
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(sql`set transaction read only`);
        await tx.execute(sql.raw(`set local statement_timeout = ${LIMIT_MS}`));
        const [row] = rowsOf<{ n: string | number }>(await tx.execute(query));
        return Number(row?.n ?? 0);
      });
    } catch (error) {
      if (codeOf(error) === TIMEOUT) return null;
      throw error;
    }
  };
  const hasColumn = async (table: string, column: string) => {
    const found = await db.execute(
      sql`select 1 as n from information_schema.columns where table_schema = current_schema() and table_name = ${table} and column_name = ${column}`,
    );
    return rowsOf(found).length > 0;
  };
  return {
    total: async (table) => run(sql`select count(*) as n from ${protectedTable(table)}`),
    async visible(table: string, scope: Scope | { kind: "any"; of: readonly Scope[] }) {
      const from = protectedTable(table);
      /** The condition one scope puts on the rows; `null` when it reaches none, `true` when all. */
      const condition = async (one: Scope): Promise<ReturnType<typeof sql> | true | null> => {
        if (one.kind === "all") return true;
        if (one.kind === "none") return null;
        if (!(await hasColumn(table, one.column))) {
          throw new Error(`The column ${one.column} is not in the table ${table}`);
        }
        const column = sql`${from}.${sql.identifier(one.column)}::text`;
        if (one.kind === "own") return sql`${column} = ${one.userId}`;
        if (one.groups.length === 0) return null;
        const groups = sql.join(one.groups.map((group) => sql`${group}`), sql`, `);
        return sql`${column} in (${groups})`;
      };
      // The rows of any of several scopes: their conditions, or-ed; one that reaches all ends it.
      const wanted = scope.kind === "any" ? scope.of : [scope];
      const conditions: ReturnType<typeof sql>[] = [];
      for (const one of wanted) {
        const found = await condition(one);
        if (found === true) return run(sql`select count(*) as n from ${from}`);
        if (found !== null) conditions.push(found);
      }
      if (conditions.length === 0) return 0;
      return run(sql`select count(*) as n from ${from} where ${sql.join(conditions, sql` or `)}`);
    },
  };
}
