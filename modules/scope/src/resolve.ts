/**
 * What a person sees of a table (ADR 0092, the extension Scope). Pure: the questions it asks of the
 * database are the `ScopeStore`, so that the rules are tested with no database, and the SQL by the
 * integration tests with a real one.
 */
export type Action = "read" | "create" | "update" | "delete";
export type RuleScope = "all" | "group" | "own";
export type Rule = {
  action: "row" | Action;
  scope: RuleScope;
  /** With `group`: 0 own group, +x below, -x above. */
  levels: number;
};

export type ProtectedTable = { ownerColumn: string | null; groupColumn: string | null };

/** A role (`r_7k2f`) or a profile (`p_seller`), by the stable id of the file of the core or of Profiles. */
export type Holder = { kind: "role" | "profile"; id: string };

/** What the answer needs of the settings file and of the database. */
export interface ScopeStore {
  /** The protected table, or null when Scope does not protect it. */
  protectedTable(tableName: string): ProtectedTable | null;
  /** The rules of a role or of a profile on a table. */
  rulesOf(who: Holder, tableName: string): Rule[];
  /** The ids of the groups the person sees: their own and the levels asked, once for the request. */
  visibleGroups(userId: string, levels: number): Promise<string[]>;
}

/**
 * Where the right the core granted comes from. The role wins (ADR 0092): when the role writes a verdict
 * for the table and the action, its scope is the one. Only when the role writes none do the profiles
 * decide, and then `profileIds` are those of the profiles whose grant counted.
 */
export type GrantedBy = { by: "role" } | { by: "profiles"; profileIds: readonly string[] };

/** Who asks, and what for. `bypass` is worked out by the Permissions core: an Admin, and the option on. */
export type Question = {
  userId: string;
  /** The one role of the person, by its id in `data/permissions.json`; null when they have none. */
  roleId: string | null;
  table: string;
  action: Action;
  bypass: boolean;
  /** Absent means the role, as before Profiles existed. */
  grantedBy?: GrantedBy;
};

/** Which rows of a table a person reaches for an action. Anything not said is `none`: closed. */
export type Decision =
  | { kind: "all" }
  | { kind: "none" }
  | { kind: "own"; column: string; userId: string }
  | { kind: "group"; column: string; groups: readonly string[] }
  /** The rows of any of them: the scopes of several profiles add up. */
  | { kind: "any"; of: readonly Decision[] };

const NONE: Decision = { kind: "none" };

/** What a scope (a rule already read) gives on a table: the shared end of every question. */
async function applyScope(
  store: ScopeStore,
  table: ProtectedTable,
  userId: string,
  rule: Pick<Rule, "scope" | "levels">,
): Promise<Decision> {
  if (rule.scope === "all") return { kind: "all" };
  if (rule.scope === "own") {
    return table.ownerColumn === null ? NONE : { kind: "own", column: table.ownerColumn, userId };
  }
  if (table.groupColumn === null) return NONE;
  const groups = await store.visibleGroups(userId, rule.levels);
  return groups.length === 0 ? NONE : { kind: "group", column: table.groupColumn, groups };
}

/** The scope of one holder on a table: an action wins over the line, no rule is none. */
async function decideFor(
  store: ScopeStore,
  table: ProtectedTable,
  who: Holder,
  question: Question,
): Promise<Decision> {
  const rules = store.rulesOf(who, question.table);
  const rule = rules.find((it) => it.action === question.action) ?? rules.find((it) => it.action === "row");
  return rule === undefined ? NONE : applyScope(store, table, question.userId, rule);
}

/**
 * The rows a person reaches under a scope given as a code (`own`, `group+1`), for an extension that
 * holds its own scopes, such as the named permissions: the rules of roles and profiles are not read.
 * A table Scope does not protect is not narrowed; a code that says nothing is closed.
 */
export async function decideCode(
  store: ScopeStore,
  question: { userId: string; table: string; code: string },
  parse: (code: string) => Pick<Rule, "scope" | "levels"> | null,
): Promise<Decision> {
  const table = store.protectedTable(question.table);
  if (table === null) return { kind: "all" };
  const rule = parse(question.code);
  return rule === null ? NONE : applyScope(store, table, question.userId, rule);
}

/** The scopes of several profiles add up, as their rights do: all wins, nothing adds nothing. */
export function union(decisions: readonly Decision[]): Decision {
  if (decisions.some((one) => one.kind === "all")) return { kind: "all" };
  const open = decisions.filter((one) => one.kind !== "none");
  if (open.length === 0) return NONE;
  return open.length === 1 ? open[0]! : { kind: "any", of: open };
}

/**
 * What the person reaches. A protected table with no rule, no role, a scope the table cannot express
 * (no owner column, no group column) or no group to see: none. `bypass` passes over every rule.
 *
 * A right that comes from profiles takes the scope the PROFILES write (`profileRules` of the file),
 * never the role's, and never a widening: a profile with no rule for the table gives the right and no
 * row, which is closed, as a role with no rule is. Several profiles add up (`union`).
 */
export async function decide(store: ScopeStore, question: Question): Promise<Decision> {
  const table = store.protectedTable(question.table);
  if (table === null) return { kind: "all" };
  if (question.bypass) return { kind: "all" };
  const granted = question.grantedBy ?? { by: "role" };
  if (granted.by === "profiles") {
    const each = await Promise.all(
      granted.profileIds.map((id) => decideFor(store, table, { kind: "profile", id }, question)),
    );
    return union(each);
  }
  if (question.roleId === null) return NONE;
  return decideFor(store, table, { kind: "role", id: question.roleId }, question);
}

/**
 * Whether a row to create or to change into this one is inside the decision: a person who only
 * reaches their own rows cannot make a row for someone else, nor hand one of theirs away. A column
 * the values do not hold cannot be checked: refused.
 */
export function allowsRow(decision: Decision, values: Record<string, unknown>): boolean {
  switch (decision.kind) {
    case "all":
      return true;
    case "none":
      return false;
    case "own":
      return values[decision.column] === decision.userId;
    case "any":
      return decision.of.some((one) => allowsRow(one, values));
    case "group": {
      const value = values[decision.column];
      return (typeof value === "string" || typeof value === "number") && decision.groups.includes(String(value));
    }
  }
}

// ---- The simulation: what a role and profiles reach with no person, or for a whole group. ----

/** The scope that limits an action, with no person: the widest of what the holders write. */
export type ScopeKind = "all" | "group" | "own" | "none";

/** What the simulation asks of the database, beyond the person's own questions. */
export interface GroupStore extends ScopeStore {
  /** The groups, their own and the levels asked (`levels` as in a rule), for a set of groups. */
  expandGroups(groupIds: readonly string[], levels: number): Promise<string[]>;
  /** The ids of the people who belong to a group. */
  membersOf(groupId: string): Promise<string[]>;
}

type Who = { roleId: string | null; profileIds: readonly string[]; table: string; action: Action };

/** The rule of one holder for an action: an action wins over the line. Same reading as `decideFor`. */
const ruleOf = (rules: readonly Rule[], action: Action) =>
  rules.find((it) => it.action === action) ?? rules.find((it) => it.action === "row");

/**
 * The rules that count for a role and profiles on an action: the role's when it writes one, else
 * those of the profiles (the role wins, ADR 0092), which then add up. A role that writes none and no
 * profile: nothing, closed.
 */
function rulesThatCount(store: ScopeStore, who: Who): Rule[] {
  const own = who.roleId === null ? undefined : ruleOf(store.rulesOf({ kind: "role", id: who.roleId }, who.table), who.action);
  if (own !== undefined) return [own];
  return who.profileIds.flatMap((id) => {
    const rule = ruleOf(store.rulesOf({ kind: "profile", id }, who.table), who.action);
    return rule === undefined ? [] : [rule];
  });
}

/** The scope that limits the action for this role and these profiles: all, group, own or none. */
export function kindOf(store: ScopeStore, who: Who): ScopeKind {
  const table = store.protectedTable(who.table);
  if (table === null) return "all";
  const kinds = rulesThatCount(store, who).map((rule): ScopeKind => {
    if (rule.scope === "own") return table.ownerColumn === null ? "none" : "own";
    if (rule.scope === "group") return table.groupColumn === null ? "none" : "group";
    return "all";
  });
  for (const wide of ["all", "group", "own"] as const) if (kinds.includes(wide)) return wide;
  return "none";
}

/** The rows of a whole group: its groups (a count of rows), or its members' own rows (at most N). */
export type GroupDecision =
  | { kind: "all" }
  | { kind: "none" }
  | { kind: "group"; column: string; groups: readonly string[] }
  | { kind: "members"; column: string; userIds: readonly string[] }
  | { kind: "any"; of: readonly GroupDecision[] };

/**
 * What a group reaches, by the same rules and the same reading of the levels as a person: `own` is the
 * rows of the members of the group, `group` its own groups and the levels asked (n±x).
 */
export async function decideForGroup(store: GroupStore, who: Who & { groupId: string }): Promise<GroupDecision> {
  const table = store.protectedTable(who.table);
  if (table === null) return { kind: "all" };
  const each = await Promise.all(
    rulesThatCount(store, who).map(async (rule): Promise<GroupDecision> => {
      if (rule.scope === "all") return { kind: "all" };
      if (rule.scope === "own") {
        if (table.ownerColumn === null) return NONE;
        const userIds = await store.membersOf(who.groupId);
        return userIds.length === 0 ? NONE : { kind: "members", column: table.ownerColumn, userIds };
      }
      if (table.groupColumn === null) return NONE;
      const groups = await store.expandGroups([who.groupId], rule.levels);
      return groups.length === 0 ? NONE : { kind: "group", column: table.groupColumn, groups };
    }),
  );
  if (each.some((one) => one.kind === "all")) return { kind: "all" };
  const open = each.filter((one) => one.kind !== "none");
  if (open.length === 0) return NONE;
  return open.length === 1 ? open[0]! : { kind: "any", of: open };
}
