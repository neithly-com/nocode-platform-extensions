import { eq, sql } from "drizzle-orm";

import type { Db } from "./context";
import { scopeGroupPaths } from "./group-paths.table";
import { scopeGroups } from "./groups.table";
import { buildPaths, checkMove, MAX_DEPTH, type MoveRefusal, type Parents } from "./groups";

/** Held for the length of a change to the tree: two changes at once could each pass the check alone. */
const TREE_LOCK = 1_935_001;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function parentsOf(tx: Tx): Promise<Map<string, string | null>> {
  const rows = await tx.select({ id: scopeGroups.id, parentId: scopeGroups.parentId }).from(scopeGroups);
  return new Map(rows.map((row) => [row.id, row.parentId]));
}

/** Rewrites the table of paths from the tree: a few hundred rows at most, in the same transaction. */
async function rebuildPaths(tx: Tx, parents: Parents) {
  await tx.delete(scopeGroupPaths);
  const paths = buildPaths(parents);
  for (let from = 0; from < paths.length; from += 1000) {
    await tx.insert(scopeGroupPaths).values(paths.slice(from, from + 1000));
  }
}

export class TreeRefused extends Error {
  readonly reason: MoveRefusal | "exists" | "has-children";
  constructor(reason: MoveRefusal | "exists" | "has-children") {
    super(
      reason === "too-deep"
        ? `The group tree can have at most ${MAX_DEPTH} levels below a root: this change would make it taller`
        : `The group tree refuses this change: ${reason}`,
    );
    this.reason = reason;
  }
}

export function groupAdmin(db: Db) {
  const change = <T>(work: (tx: Tx) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${TREE_LOCK})`);
      return work(tx);
    });
  return {
    createGroup: (id: string, name: string, parentId: string | null = null) =>
      change(async (tx) => {
        const parents = await parentsOf(tx);
        if (parents.has(id)) throw new TreeRefused("exists");
        // Made as a root first, then moved: one check for every way a group gets its parent.
        parents.set(id, null);
        const refusal = checkMove(parents, id, parentId);
        if (refusal !== null) throw new TreeRefused(refusal);
        await tx.insert(scopeGroups).values({ id, name, parentId });
        await rebuildPaths(tx, parents.set(id, parentId));
      }),
    moveGroup: (id: string, parentId: string | null) =>
      change(async (tx) => {
        const parents = await parentsOf(tx);
        const refusal = checkMove(parents, id, parentId);
        if (refusal !== null) throw new TreeRefused(refusal);
        await tx.update(scopeGroups).set({ parentId }).where(eq(scopeGroups.id, id));
        await rebuildPaths(tx, parents.set(id, parentId));
      }),
    deleteGroup: (id: string) =>
      change(async (tx) => {
        const parents = await parentsOf(tx);
        if ([...parents.values()].includes(id)) throw new TreeRefused("has-children");
        await tx.delete(scopeGroups).where(eq(scopeGroups.id, id));
        parents.delete(id);
        await rebuildPaths(tx, parents);
      }),
  };
}
