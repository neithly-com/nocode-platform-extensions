import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase } from "drizzle-orm/pg-core";

import type { Services } from "./access";
import { buildPermissions } from "./build-permissions";
import { drizzleStore } from "./drizzle-store";
import { permissionsData } from "./permissions-data";

const PROFILES = "neithly-com--profiles";
const SCOPE = "neithly-com--scope";

/**
 * The free functions of the core, for the code of a project outside a workflow (ADR 0092):
 * `const permissions = createPermissions(db, context.use)`, then `await permissions.can(userId,
 * "orders", "delete")`, `assertCan`, `scoped` (the `where` of a query), `roleOf`, `hasRole`.
 * `use` lends the services of the other extensions; without it the profiles and the scope are not
 * asked, so a right the role does not give is refused (never opened).
 */
export function createPermissions(
  db: PgAsyncDatabase<NodePgQueryResultHKT>,
  use: (extension: string) => unknown = () => undefined,
) {
  return buildPermissions({
    file: permissionsData,
    store: () => drizzleStore(db),
    services: () => ({
      profiles: use(PROFILES) as Services["profiles"],
      scope: use(SCOPE) as Services["scope"],
    }),
  });
}
