/** The right a role may have on a protected table. */
export const ACTIONS = ["read", "create", "update", "delete"] as const;
export type Action = (typeof ACTIONS)[number];

export interface RoleEntry {
  /** Stable: made once, never changed. The database holds this, never the name. */
  id: string;
  /** Readable, and the one the code of the project uses: it may be renamed. */
  name: string;
  system?: boolean;
  /**
   * Where the role stands in the tree of the roles (the id of the role above it). Admin is the root
   * and has none. A role gives and takes away the roles placed below it, never its own nor one above
   * it or on another branch. It changes no right on the data: nothing is inherited.
   */
  parent?: string;
}

/** What the rules say of one action: granted, or refused (a refusal wins over the profiles). */
export type Verdict = "granted" | "denied";
export type Rules = Record<string, Record<string, Partial<Record<Action, Verdict>>>>;

/** `data/permissions.json`, as read: the roles always hold Admin, whatever the file says. */
export interface Permissions {
  version: 1;
  adminBypass: boolean;
  /**
   * Written when Scope is installed (ADR 0092): the rights of this file were made to be narrowed by
   * it. A file that says so and no Scope to answer closes every right, on every database, since
   * the mark is versioned with the rules. Taking the mark off accepts that Scope is gone.
   */
  scoped: boolean;
  defaultRole: string;
  tables: string[];
  roles: RoleEntry[];
  /**
   * The rights, by table, then role id, then action: `rules.clients.r_mgr.read = "granted"`. A
   * missing entry is no verdict. An id that is no role grants nothing (the check of the project
   * says it).
   */
  rules: Rules;
}

export const ADMIN_ID = "r_admin";
const ID = /^r_[a-z0-9_]{1,40}$/;
const NAME = /^[A-Za-z][A-Za-z0-9 _-]{0,39}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads and checks the document. Every problem is listed, and a document with one is refused whole:
 * the application does not start on it, so an error never opens a right (ADR 0092).
 */
export function readPermissions(text: string): { permissions: Permissions } | { problems: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { problems: ["The file is not JSON"] };
  }
  if (!isObject(raw)) return { problems: ["The file is not an object"] };
  const problems: string[] = [];
  if (raw.version !== 1) problems.push("version must be 1");
  if (typeof raw.adminBypass !== "boolean") problems.push("adminBypass must be true or false");
  const tables = Array.isArray(raw.tables) && raw.tables.every((t) => typeof t === "string");
  if (!tables) problems.push("tables must be a list of table names");
  const roles: RoleEntry[] = [];
  if (!Array.isArray(raw.roles)) problems.push("roles must be a list");
  else {
    for (const entry of raw.roles) {
      if (!isObject(entry) || typeof entry.id !== "string" || !ID.test(entry.id)) {
        problems.push("each role needs an id like r_7k2f");
        continue;
      }
      if (typeof entry.name !== "string" || !NAME.test(entry.name)) {
        problems.push(`role ${entry.id}: its name is missing or not a name`);
        continue;
      }
      roles.push({
        id: entry.id,
        name: entry.name,
        ...(entry.system === true && { system: true }),
        ...(typeof entry.parent === "string" && { parent: entry.parent }),
      });
    }
  }
  const rules: Rules = {};
  if (raw.rules !== undefined) {
    if (!isObject(raw.rules)) problems.push("rules must be an object");
    else {
      for (const [table, byRole] of Object.entries(raw.rules)) {
        if (tables && !(raw.tables as string[]).includes(table)) {
          problems.push(`rules: ${table} is not a protected table`);
        } else if (!isObject(byRole)) problems.push(`rules.${table} must be an object`);
        else {
          for (const [role, byAction] of Object.entries(byRole)) {
            if (!isObject(byAction)) {
              problems.push(`rules.${table}.${role} must be an object`);
              continue;
            }
            for (const [action, verdict] of Object.entries(byAction)) {
              if (!(ACTIONS as readonly string[]).includes(action)) {
                problems.push(`rules.${table}.${role}: ${action} is not read, create, update or delete`);
              } else if (verdict === "none") {
                // What a cell of the screen writes to clear a verdict: the same as no entry.
              } else if (verdict !== "granted" && verdict !== "denied") {
                problems.push(`rules.${table}.${role}.${action} must be "granted", "denied" or "none"`);
              } else ((rules[table] ??= {})[role] ??= {})[action as Action] = verdict;
            }
          }
        }
      }
    }
  }
  const ids = roles.map((role) => role.id);
  if (new Set(ids).size !== ids.length) problems.push("two roles have the same id");
  const names = roles.map((role) => role.name.toLowerCase());
  if (new Set(names).size !== names.length) problems.push("two roles have the same name");
  // Admin always exists: a file that leaves it out is completed, never refused for it.
  if (!ids.includes(ADMIN_ID)) roles.unshift({ id: ADMIN_ID, name: "Admin", system: true });
  // The tree: every role but Admin stands below another, by default below Admin; no cycle. Looked up
  // by id once, and a chain already walked is not walked again: a long chain stays linear.
  const byId = new Map(roles.map((role) => [role.id, role]));
  for (const role of roles) {
    if (role.id === ADMIN_ID) {
      delete role.parent;
      continue;
    }
    role.parent ??= ADMIN_ID;
    if (!byId.has(role.parent)) {
      problems.push(`role ${role.id}: its parent ${role.parent} is not a role of the file`);
    }
  }
  if (problems.length === 0) {
    const walked = new Set<string>();
    for (const role of roles) {
      const path = new Set<string>();
      for (let at: RoleEntry | undefined = role; at?.parent && !walked.has(at.id); at = byId.get(at.parent)) {
        if (path.has(at.id)) {
          problems.push(`the roles ${role.id} and ${at.id} stand under each other`);
          break;
        }
        path.add(at.id);
      }
      for (const id of path) walked.add(id);
    }
  }
  const standard = roles.find((role) => role.id === raw.defaultRole);
  if (!standard) problems.push("defaultRole must be the id of a role of the file");
  else if (standard.id === ADMIN_ID) problems.push("the default role is never Admin");
  if (problems.length > 0) return { problems };
  return {
    permissions: {
      version: 1,
      adminBypass: raw.adminBypass as boolean,
      scoped: raw.scoped === true,
      defaultRole: raw.defaultRole as string,
      tables: raw.tables as string[],
      roles,
      rules,
    },
  };
}

/** True when `id` stands strictly below `above` in the tree of the roles. */
export function isBelow(roles: readonly RoleEntry[], id: string, above: string): boolean {
  const seen = new Set<string>();
  for (let at = roles.find((role) => role.id === id)?.parent; at && !seen.has(at); ) {
    if (at === above) return true;
    seen.add(at);
    at = roles.find((role) => role.id === at)?.parent;
  }
  return false;
}

/**
 * The file without the role `id`: the roles below it move up under its parent, and its entries in
 * `rules` go with it, so no id is left in the file that is no role. Admin and the default role are
 * never removed here (the default one is replaced first, by its own screen).
 */
export function withoutRole(file: Permissions, id: string): Permissions {
  const gone = file.roles.find((role) => role.id === id);
  if (!gone || id === ADMIN_ID || id === file.defaultRole) return file;
  const rules: Rules = {};
  for (const [table, byRole] of Object.entries(file.rules)) {
    const { [id]: _removed, ...kept } = byRole;
    if (Object.keys(kept).length > 0) rules[table] = kept;
  }
  return {
    ...file,
    rules,
    roles: file.roles
      .filter((role) => role.id !== id)
      .map((role) => (role.parent === id ? { ...role, parent: gone.parent } : role)),
  };
}
