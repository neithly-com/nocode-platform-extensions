import { NO_GROUPS, type ScopeSettings } from "./settings";
import type { Action } from "./resolve";

/**
 * What Scope reads of the files of the core and of Profiles: `rules` by table, then holder id, then
 * action, as `granted` or `denied` (`rules.clients.r_mgr.read = "granted"`). A right that exists is a
 * `granted`.
 */
export type RightRules = Record<string, Record<string, Partial<Record<Action, "granted" | "denied">>>>;
export type RightsFiles = {
  /** `rules` of `data/permissions.json`. */
  permissions: RightRules;
  /** `rules` of `data/profiles.json`; none when Profiles is not installed. */
  profiles?: RightRules;
};

type Rules = ScopeSettings["rules"];

/** The granted actions of each holder, table by table: `[table, holder id, action]`. */
function* granted(rules: RightRules): Generator<[string, string, Action]> {
  for (const [table, byHolder] of Object.entries(rules)) {
    for (const [id, byAction] of Object.entries(byHolder)) {
      for (const [action, verdict] of Object.entries(byAction)) {
        if (verdict === "granted") yield [table, id, action as Action];
      }
    }
  }
}

/**
 * The file written when Scope is added to a project that already has rights. Without a rule a
 * protected table is closed, so adding Scope would take every row from everyone at once: this writes
 * "all" for each right that exists, in the changes of the branch where the person sees it, so that
 * nothing changes until they narrow a scope themselves. A holder with no `granted` on a table gets no
 * rule: it had no row before either.
 */
export function settingsForExistingRights(files: RightsFiles): ScopeSettings {
  const tables: ScopeSettings["tables"] = {};
  const collect = (source: RightRules | undefined): Rules => {
    const rules: Rules = {};
    for (const [table, id] of [...granted(source ?? {})].map(([t, i]) => [t, i] as const)) {
      tables[table] = { ownerColumn: null, groupColumn: null };
      (rules[table] ??= {})[id] = { row: "all" };
    }
    return rules;
  };
  const rules = collect(files.permissions);
  return { version: 1, groups: NO_GROUPS, tables, rules, profileRules: collect(files.profiles) };
}

export type RightWithoutScope = { holder: "role" | "profile"; id: string; table: string; action: Action };

/**
 * The rights granted on a protected table with no scope at all (neither for the action nor for the
 * line): they give no row. They come only from a file edited by hand, since a screen writes a right
 * and its scope together; the screen and `check` name each one.
 */
export function rightsWithoutScope(files: RightsFiles, settings: ScopeSettings): RightWithoutScope[] {
  const found: RightWithoutScope[] = [];
  const scan = (source: RightRules | undefined, rules: Rules, kind: "role" | "profile") => {
    for (const [table, id, action] of granted(source ?? {})) {
      if (settings.tables[table] === undefined) continue;
      const written = rules[table]?.[id] ?? {};
      if (written[action] === undefined && written["row"] === undefined) {
        found.push({ holder: kind, id, table, action });
      }
    }
  };
  scan(files.permissions, settings.rules, "role");
  scan(files.profiles, settings.profileRules, "profile");
  return found;
}
