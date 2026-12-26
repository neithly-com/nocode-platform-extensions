/** The tree of the groups: what is allowed in it, and the table of paths made from it. */

/**
 * The most levels between a root and a group below it (11 levels in all). The table of paths holds each
 * pair once, so a deep tree costs rows, not time per request: measured with 10 levels below.
 */
export const MAX_DEPTH = 10;

/** What a rule may ask of n+x and n-x: it widens by levels the person sees, not by the height of the tree. */
export const MAX_LEVELS = 3;

/** Each group and its parent, null for a root. */
export type Parents = ReadonlyMap<string, string | null>;

export type Path = { ancestorId: string; groupId: string; depth: number };

/** The groups from a group up to its root, the group first. Stops at the first return: a cycle counts each once. */
function chainOf(parents: Parents, id: string): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  let current: string | null | undefined = id;
  while (current !== null && current !== undefined && parents.has(current) && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    current = parents.get(current);
  }
  return chain;
}

export type MoveRefusal = "unknown-group" | "unknown-parent" | "cycle" | "too-deep";

/**
 * Whether a group may take this parent (null for none). Refuses a cycle (a group under itself or
 * under one of its own), and a tree that would be taller than `MAX_DEPTH` levels below the root.
 */
export function checkMove(parents: Parents, id: string, parentId: string | null): MoveRefusal | null {
  if (!parents.has(id)) return "unknown-group";
  if (parentId !== null && !parents.has(parentId)) return "unknown-parent";
  if (parentId !== null && chainOf(parents, parentId).includes(id)) return "cycle";
  const after = new Map(parents).set(id, parentId);
  for (const group of after.keys()) {
    if (chainOf(after, group).length - 1 > MAX_DEPTH) return "too-deep";
  }
  return null;
}

/**
 * Every pair ancestor, descendant down to `MAX_DEPTH`, a group being its own ancestor at 0. A cycle
 * already in the data is cut at its first return, so that each group is counted once and the build
 * ends.
 */
export function buildPaths(parents: Parents): Path[] {
  const paths: Path[] = [];
  for (const group of parents.keys()) {
    chainOf(parents, group)
      .slice(0, MAX_DEPTH + 1)
      .forEach((ancestorId, depth) => paths.push({ ancestorId, groupId: group, depth }));
  }
  return paths;
}
