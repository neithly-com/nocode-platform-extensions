import { eq, sql } from "drizzle-orm";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase } from "drizzle-orm/pg-core";

import { permissionsDone } from "./done.table";
import type { RolesStore } from "./role-of";
import { permissionsUserRoles } from "./user-roles.table";

type Db = PgAsyncDatabase<NodePgQueryResultHKT>;

const COPY = "copy-auth-users-roles";

/** Once per process: asked at the first question, and the database remembers it for good. */
let copied: Promise<void> | undefined;

/**
 * The rows of a raw query. The node-postgres driver of Drizzle 1.0 gives the array itself, older
 * drivers gave `{ rows }`: both are read, so that a change of driver does not close the application.
 */
export function rowsOf<Row>(result: unknown): Row[] {
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}

export const drizzleStore = (db: Db): RolesStore => ({
  copyOldRolesOnce(idOfName) {
    // One transaction, and one winner when two starts race: only the one that writes the marker
    // copies, so a role taken away later never comes back at the next start.
    copied ??= db
      .transaction(async (tx) => {
        const won = await tx
          .insert(permissionsDone)
          .values({ name: COPY })
          .onConflictDoNothing()
          .returning({ name: permissionsDone.name });
        if (won.length === 0) return;
        const old = await tx.execute(
          sql`select id, role from auth_users where role is not null`,
        );
        for (const row of rowsOf<{ id: string; role: string }>(old)) {
          // A name the file does not have keeps its row, under an id the file lacks: the person
          // has no role (closed, said in the log), never the default one.
          const roleId = idOfName(row.role) ?? `unknown:${row.role}`;
          if (roleId.startsWith("unknown:")) {
            console.error(
              `The old role ${row.role} of a person is not in permissions.json: they have no role until one is given`,
            );
          }
          await tx
            .insert(permissionsUserRoles)
            .values({ userId: row.id, roleId })
            .onConflictDoNothing();
        }
      })
      .catch((error) => {
        copied = undefined;
        throw error;
      });
    return copied;
  },
  async roleIdOf(userId) {
    const [row] = await db
      .select({ roleId: permissionsUserRoles.roleId })
      .from(permissionsUserRoles)
      .where(eq(permissionsUserRoles.userId, userId))
      .limit(1);
    return row?.roleId ?? null;
  },
  serialized: (work) =>
    // One lock of the database for every call of this kind, held by a transaction. `work` reads and
    // writes through that transaction (`tx`) and takes no other connection: callers that wait for
    // the lock hold one connection each, and the one that holds it needs no more, so a pool
    // smaller than the calls at once cannot starve itself. Callers of any process enter one at a
    // time, and the writes are committed when the lock goes.
    db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('permissions-roles'))`);
      return work(drizzleStore(tx as unknown as Db));
    }),
  async countWithRole(roleId) {
    const result = await db.execute(
      // Only people who still exist: a row kept for a deleted account is not an Admin to count on.
      sql`select count(*)::int as n from permissions_user_roles r
          join auth_users u on u.id = r.user_id where r.role_id = ${roleId}`,
    );
    return rowsOf<{ n: number }>(result)[0]?.n ?? 0;
  },
  async writeRoleId(userId, roleId) {
    if (roleId === null) {
      await db.delete(permissionsUserRoles).where(eq(permissionsUserRoles.userId, userId));
      return;
    }
    await db
      .insert(permissionsUserRoles)
      .values({ userId, roleId })
      .onConflictDoUpdate({ target: permissionsUserRoles.userId, set: { roleId } });
  },
});
