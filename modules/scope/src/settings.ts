import { MAX_LEVELS } from "./groups";
import { isIdentifier } from "./identifier";
import type { Action, Holder, ProtectedTable, Rule, RuleScope } from "./resolve";

/**
 * `data/scope.json`: the rules of Scope, a file of the project like those of the core, so that they go
 * from Dev to Production by a merge. Roles are keyed by their stable id in `data/permissions.json` (`r_7k2f`), not by name: a renamed role loses no one, and an id is a name in a file, not a row of one database.
 * Only the groups, their tree and their members stay in the database.
 */
export type GroupSettings = {
  /** `none`: no group, and "group" is not offered. `column`: a column of the table of the people. `table`: `scope_user_groups`. */
  source: "none" | "column" | "table";
  peopleTable: string | null;
  peopleIdColumn: string | null;
  peopleGroupColumn: string | null;
  hierarchical: boolean;
};

export type ScopeSettings = {
  version: 1;
  groups: GroupSettings;
  /** The protected tables, and the columns that say whose a row is. */
  tables: Record<string, ProtectedTable>;
  /** By table, then role id, then action. */
  rules: RulesByTable;
  /** The same for the rights a profile gives; none is no rule, which is closed. */
  profileRules: RulesByTable;
};

/**
 * A scope as one value, since a cell of the grid writes one value: `all`, `own`, `group` (n), `group+2`
 * (n+2, the sub-groups down to 2 levels), `group-1` (n-1, the group and the one above).
 */
export type ScopeCode = string;
/** By table, then role or profile id, then action: the order of `data/permissions.json` and `data/profiles.json`. */
type RulesByTable = Record<string, Record<string, Partial<Record<"row" | Action, ScopeCode>>>>;

const CODE = /^(all|own|group([+-][1-3])?)$/;

/** The scope and levels a code says, or null for a code that says none. */
export function parseCode(code: unknown): { scope: RuleScope; levels: number } | null {
  if (typeof code !== "string" || !CODE.test(code)) return null;
  if (code === "all" || code === "own") return { scope: code, levels: 0 };
  return { scope: "group", levels: code === "group" ? 0 : Number(code.slice(5)) };
}

/** The code of a scope and its levels. */
export const codeOf = (scope: RuleScope, levels = 0): ScopeCode =>
  scope === "group" && levels !== 0 ? `group${levels > 0 ? "+" : ""}${levels}` : scope;

export const NO_GROUPS: GroupSettings = {
  source: "none",
  peopleTable: null,
  peopleIdColumn: null,
  peopleGroupColumn: null,
  hierarchical: false,
};

export type RuleRefusal = "unknown-action" | "unknown-scope" | "levels" | "no-groups" | "no-column";

/**
 * Whether a rule may be written. A scope the table or the groups cannot carry out is refused, so
 * that it is not saved to be closed at the first request without a word.
 */
export function checkRule(
  rule: Rule,
  context: { groupsOn: boolean; ownerColumn: string | null; groupColumn: string | null },
): RuleRefusal | null {
  if (!["row", "read", "create", "update", "delete"].includes(rule.action)) return "unknown-action";
  if (!["all", "group", "own"].includes(rule.scope)) return "unknown-scope";
  if (!Number.isInteger(rule.levels) || Math.abs(rule.levels) > MAX_LEVELS) return "levels";
  if (rule.scope !== "group" && rule.levels !== 0) return "levels";
  if (rule.scope === "group" && !context.groupsOn) return "no-groups";
  if (rule.scope === "group" && context.groupColumn === null) return "no-column";
  if (rule.scope === "own" && context.ownerColumn === null) return "no-column";
  return null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * What is wrong with a document, one line each with the path; empty when it is sound. `roleIds`,
 * when the core's file is at hand, adds a line for a rule of a role that does not exist. Used before
 * a screen writes the file, by the check of the project, and at start (a bad file refuses to start).
 */
export function settingsProblems(
  doc: unknown,
  roleIds?: readonly string[],
  profileIds?: readonly string[],
): string[] {
  if (!isObject(doc)) return ["The document is not an object"];
  const problems: string[] = [];
  if (doc["version"] !== 1) problems.push("version: must be 1");
  const groups = doc["groups"];
  let groupsOn = false;
  if (!isObject(groups)) problems.push("groups: missing");
  else {
    const source = groups["source"];
    if (source !== "none" && source !== "column" && source !== "table") problems.push("groups.source: none, column or table");
    groupsOn = source === "column" || source === "table";
    if (source === "column") {
      for (const key of ["peopleTable", "peopleIdColumn", "peopleGroupColumn"] as const) {
        if (!isIdentifier(groups[key])) problems.push(`groups.${key}: a table or column name, with a column source`);
      }
    }
    if (typeof groups["hierarchical"] !== "boolean") problems.push("groups.hierarchical: true or false");
  }
  const tables = doc["tables"];
  const tableColumns: Record<string, { ownerColumn: string | null; groupColumn: string | null }> = {};
  if (!isObject(tables)) problems.push("tables: missing");
  else {
    for (const [name, columns] of Object.entries(tables)) {
      if (!isIdentifier(name)) problems.push(`tables.${name}: not a valid table name`);
      if (!isObject(columns)) {
        problems.push(`tables.${name}: an object with ownerColumn and groupColumn`);
        continue;
      }
      const owner = columns["ownerColumn"] ?? null;
      const group = columns["groupColumn"] ?? null;
      if (owner !== null && !isIdentifier(owner)) problems.push(`tables.${name}.ownerColumn: not a valid column name`);
      if (group !== null && !isIdentifier(group)) problems.push(`tables.${name}.groupColumn: not a valid column name`);
      tableColumns[name] = { ownerColumn: isIdentifier(owner) ? owner : null, groupColumn: isIdentifier(group) ? group : null };
    }
  }
  const checkRules = (name: "rules" | "profileRules", known: readonly string[] | undefined, what: string) => {
    const rules = doc[name];
    if (!isObject(rules)) {
      // Older files have no profileRules: none is no rule, which is closed.
      if (name === "rules" || rules !== undefined) problems.push(`${name}: missing`);
      return;
    }
    for (const [table, byHolder] of Object.entries(rules)) {
      const columns = tableColumns[table];
      if (columns === undefined) problems.push(`${name}.${table}: the table is not in "tables"`);
      if (!isObject(byHolder)) {
        problems.push(`${name}.${table}: an object by ${what} id`);
        continue;
      }
      for (const [holder, byAction] of Object.entries(byHolder)) {
        if (known !== undefined && !known.includes(holder)) problems.push(`${name}.${table}.${holder}: no such ${what} id`);
        if (!isObject(byAction)) {
          problems.push(`${name}.${table}.${holder}: an object by action`);
          continue;
        }
        for (const [action, one] of Object.entries(byAction)) {
          const where = `${name}.${table}.${holder}.${action}`;
          const parsed = parseCode(one);
          if (parsed === null) {
            problems.push(`${where}: a scope is all, own, group, or group+1 to group+3 / group-1 to group-3`);
            continue;
          }
          const refusal = checkRule(
            { action: action as Rule["action"], ...parsed },
            { groupsOn, ownerColumn: columns?.ownerColumn ?? null, groupColumn: columns?.groupColumn ?? null },
          );
          if (refusal !== null) problems.push(`${where}: ${refusal}`);
        }
      }
    }
  };
  checkRules("rules", roleIds, "role");
  checkRules("profileRules", profileIds, "profile");
  return problems;
}

/** Reads a document: sound or it throws, which is how an application refuses to start on a bad file. */
export function parseSettings(source: string): ScopeSettings {
  let doc: unknown;
  try {
    doc = JSON.parse(source);
  } catch {
    throw new Error("data/scope.json is not valid JSON");
  }
  const problems = settingsProblems(doc);
  if (problems.length > 0) throw new Error(`data/scope.json is not valid: ${problems.join("; ")}`);
  const settings = doc as Omit<ScopeSettings, "profileRules"> & { profileRules?: RulesByTable };
  return { ...settings, profileRules: settings.profileRules ?? {} };
}

/** The rules of a role on a table, as the resolver reads them. */
export function rulesOf(settings: ScopeSettings, who: Holder, table: string): Rule[] {
  const byAction = (who.kind === "role" ? settings.rules : settings.profileRules)[table]?.[who.id] ?? {};
  return Object.entries(byAction).flatMap(([action, code]) => {
    const parsed = parseCode(code);
    return parsed === null ? [] : [{ action: action as Rule["action"], ...parsed }];
  });
}
