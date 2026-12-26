import type { ExtensionContext } from "@repo/extension-sdk";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase } from "drizzle-orm/pg-core";

export type Db = PgAsyncDatabase<NodePgQueryResultHKT>;

/** The database the application lends its extensions. */
export const dbOf = (context: ExtensionContext) => context.services.db as Db;
