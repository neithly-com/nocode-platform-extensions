// Loads the provider of a module in `node --test`, with no dependency: the SDK and Drizzle, which only
// a project of the platform has, are replaced by what a provider uses of them, and the imports of the
// modules find their `.ts` file. The account read is the row the test gives, whatever the query.
import { registerHooks } from "node:module";

const STUBS: Record<string, string> = {
  "@repo/extension-sdk":
    "export const [defineProvider, defineRoute, defineTable, privateColumn, defineNode, defineHook, defineCheck] = Array(7).fill((it) => it);",
  // Only built, never run: a route's schemas are read by the tool, not by the tests.
  zod: `
    const chain = new Proxy(function () {}, { get: (_, key) => (key === "then" ? undefined : chain), apply: () => chain });
    export const z = chain;`,
  "drizzle-orm": `
    export const eq = (column, value) => ({ column, value });
    export const inArray = (column, values) => ({ column, values });
    export const sql = Object.assign((parts, column) => ({ column, increment: parts[1] }), {
      identifier: (name) => name,
      join: (items) => items,
    });`,
  // A column is known by the name the table gives it, whatever its type and its options.
  "drizzle-orm/pg-core": `
    const column = () => new Proxy({}, { get: (_, key, self) => (key === "then" ? undefined : () => self) });
    export const [bigint, integer, text, timestamp, uuid] = Array(5).fill(column);
    export const snakeCase = {
      table: (name, columns) => Object.fromEntries(Object.keys(columns).map((key) => [key, name + "." + key])),
    };`,
};

registerHooks({
  resolve(specifier, context, next) {
    const stub = STUBS[specifier];
    if (stub !== undefined) {
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
    }
    const local = specifier.startsWith("./") && !specifier.endsWith(".ts");
    return next(local ? `${specifier}.ts` : specifier, context);
  },
});

/** A database whose table holds `rows` (named as in the table), and what was asked of it. */
export function databaseOf(rows: Record<string, unknown>[]) {
  const nameOf = (column: string) => column.slice(column.indexOf(".") + 1);
  const asked: { column: string; value: unknown }[] = [];
  const db = {
    // One column of one row set to itself plus a number: what a sign-out writes.
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: async (condition: { column: string; value: unknown }) => {
          for (const row of rows) {
            if (row[nameOf(condition.column)] !== condition.value) continue;
            for (const key of Object.keys(values)) row[key] = (row[key] as number) + 1;
          }
        },
      }),
    }),
    select: (fields: Record<string, string>) => ({
      from: () => ({
        where: (condition: { column: string; value: unknown }) => ({
          limit: async (count: number) => {
            asked.push(condition);
            return rows
              .filter((row) => row[nameOf(condition.column)] === condition.value)
              .slice(0, count)
              .map((row) =>
                Object.fromEntries(
                  Object.entries(fields).map(([key, column]) => [key, row[nameOf(column)]]),
                ),
              );
          },
        }),
      }),
    }),
  };
  return { db, asked };
}

/** A request that carries `token`, or none. */
export const requestWith = (token?: string) => ({
  headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
});
