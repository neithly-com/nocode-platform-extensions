/**
 * The codes of Scope (the same ones): `all`, `own`, `group`, and `group+1` to `group+3` (their group
 * and the levels below) or `group-1` to `group-3` (and the levels above). Everything but `all`
 * needs the Scope extension; without it a grant that names one is closed.
 */
export type GrantScope = "all" | "own" | "group" | `group${"+" | "-"}${1 | 2 | 3}`;
export const LIMITED = /^(own|group([+-][1-3])?)$/;

/** A named permission: `orders.cancel`, the table it concerns (if any) and what it is for. */
export interface PermissionDefinition {
  /** Stable, made once, never changed: grants point at it, so a rename loses nothing. */
  id: string;
  /** What the code asks for: `can("orders.cancel", …)`. Lower case words joined by dots. */
  name: string;
  /** The table whose rows the scope applies to; no table, no scope. */
  table?: string;
  description?: string;
}

/**
 * What one cell of the grid holds, a single value (ADR 0090): a scope grants, `denied` refuses (a
 * role only: a profile never refuses), `none` writes nothing, as does a missing entry.
 */
export type RoleGrant = GrantScope | "denied" | "none";
export type ProfileGrant = GrantScope | "none";

/** `data/named-permissions.json`: definitions and who holds them, by stable id (ADR 0092). */
export interface NamedRules {
  version: 1;
  permissions: PermissionDefinition[];
  /** role id → permission id → what the cell holds */
  roles: Record<string, Record<string, RoleGrant>>;
  /** profile id → permission id → what the cell holds */
  profiles: Record<string, Record<string, ProfileGrant>>;
}

export const emptyRules: NamedRules = { version: 1, permissions: [], roles: {}, profiles: {} };

const NAME = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads and validates the file. Anything wrong throws a sentence that says where: the application
 * then refuses to start and the check of the project says the same, so a broken file never opens
 * anything (a right nobody can read is none).
 */
export function parseRules(text: string): NamedRules {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("named-permissions.json is not valid JSON");
  }
  if (!isRecord(raw) || raw.version !== 1) {
    throw new Error("named-permissions.json: version must be 1");
  }
  if (!Array.isArray(raw.permissions)) {
    throw new Error("named-permissions.json: permissions must be a list");
  }
  const ids = new Set<string>();
  const names = new Set<string>();
  const permissions = raw.permissions.map((each: unknown, index) => {
    const where = `permissions[${index}]`;
    if (!isRecord(each)) throw new Error(`named-permissions.json: ${where} must be an object`);
    const { id, name, table, description } = each;
    if (typeof id !== "string" || id === "") throw new Error(`${where} needs an id`);
    if (typeof name !== "string" || !NAME.test(name)) {
      throw new Error(`${where}: name ${String(name)} must look like orders.cancel`);
    }
    if (ids.has(id)) throw new Error(`${where}: the id ${id} is used twice`);
    if (names.has(name)) throw new Error(`${where}: the name ${name} is used twice`);
    if (table !== undefined && (typeof table !== "string" || table === "")) {
      throw new Error(`${where}: table must be a name`);
    }
    if (description !== undefined && typeof description !== "string") {
      throw new Error(`${where}: description must be text`);
    }
    ids.add(id);
    names.add(name);
    return { id, name, table, description } as PermissionDefinition;
  });
  const byId = new Map(permissions.map((each) => [each.id, each]));

  const grants = <G extends string>(key: "roles" | "profiles", allowed: readonly G[]) => {
    const section = raw[key] ?? {};
    if (!isRecord(section)) throw new Error(`named-permissions.json: ${key} must be an object`);
    const out: Record<string, Record<string, G>> = {};
    for (const [holder, entries] of Object.entries(section)) {
      if (!isRecord(entries)) throw new Error(`${key}.${holder} must be an object`);
      const read: Record<string, G> = {};
      for (const [permissionId, grant] of Object.entries(entries)) {
        const permission = byId.get(permissionId);
        const where = `${key}.${holder}.${permissionId}`;
        if (!permission) throw new Error(`${where}: no permission has this id`);
        if (
          typeof grant !== "string" ||
          !((allowed as readonly string[]).includes(grant) || (LIMITED.test(grant) && allowed.includes("own" as G)))
        ) {
          throw new Error(`${where}: must be none, all, own, group, group+1 to group+3, group-1 to group-3${allowed.includes("denied" as G) ? ", or denied" : ""}`);
        }
        if (LIMITED.test(grant) && permission.table === undefined) {
          throw new Error(`${where}: ${permission.name} has no table, so no scope`);
        }
        read[permissionId] = grant as G;
      }
      out[holder] = read;
    }
    return out;
  };
  return {
    version: 1,
    permissions,
    roles: grants<RoleGrant>("roles", ["all", "own", "group", "denied", "none"]),
    profiles: grants<ProfileGrant>("profiles", ["all", "own", "group", "none"]),
  };
}
