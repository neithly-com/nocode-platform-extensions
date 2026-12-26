import { type Access, decide, type Subject } from "./decide";
import { PermissionRefused } from "./errors";
import type { NamedRules } from "./rules";
import { anyOf, isFilter, type ScopeFilter, type ScopeSource } from "./scope";

/** What the service needs from the application and from the sibling extensions. */
export interface NamedDeps {
  /** The rules as read at start. A function so that a test, or a reload, can change them. */
  rules(): NamedRules;
  /** The role (by stable id) and profiles of a person, from Permissions and Profiles when installed. */
  subjectOf(userId: string): Promise<Subject>;
  /** Present when Scope is installed. */
  scope?: ScopeSource | undefined;
  /** True when the row of `table` with that primary key is inside the filter: one query by key. */
  rowInScope(table: string, id: string, filter: ScopeFilter): Promise<boolean>;
}

export type Person = string | { id: string };
const idOf = (person: Person) => (typeof person === "string" ? person : person.id);

const warned = new Set<string>();

/**
 * `can`, `assertCan` and `scopeFor` (ADR 0092), made once for an application. They hold no state of
 * their own: the rules come from the file read at start, and who has which role or profile is read
 * at each call, so a role given or taken away counts at once.
 */
export function createNamedPermissions(deps: NamedDeps) {
  const scopeInstalled = deps.scope !== undefined;

  async function accessOf(name: string, userId: string): Promise<Access> {
    const rules = deps.rules();
    if (!rules.permissions.some((each) => each.name === name) && !warned.has(name)) {
      // Closed, and said once: the check of the project reports it before a merge.
      warned.add(name);
      console.warn(`Named permissions: ${name} is not defined, so it refuses everyone.`);
    }
    return decide(rules, name, await deps.subjectOf(userId), scopeInstalled);
  }

  async function filterOf(name: string, userId: string, access: Access): Promise<ScopeFilter> {
    if (access.kind === "none") return { kind: "none" };
    if (access.kind === "all") return { kind: "all" };
    const table = deps.rules().permissions.find((each) => each.name === name)?.table;
    if (table === undefined || !deps.scope) return { kind: "none" };
    const leaves = await Promise.all(
      access.scopes.map((scope) => deps.scope!.filterFor({ userId, table, scope })),
    );
    // A scope that cannot say closes: it is left out, never read as "all".
    return anyOf(leaves.map((leaf) => (isFilter(leaf) ? leaf : { kind: "none" as const })));
  }

  /**
   * Whether a person holds the permission over that row. When the grant is limited to some rows
   * (`own`, `group`) the `id` is required: a call without it answers no, and says why once, so a
   * forgotten `id` can never let someone act on any row. For a menu or a button, `canSome`.
   */
  async function can(name: string, person: Person, options: { id?: string | undefined } = {}) {
    const userId = idOf(person);
    const access = await accessOf(name, userId);
    if (access.kind === "none") return false;
    if (access.kind === "all") return true;
    if (options.id === undefined) {
      if (!warned.has(`id:${name}`)) {
        warned.add(`id:${name}`);
        console.warn(`Named permissions: ${name} is limited to some rows, so can() needs { id }; it answers no without.`);
      }
      return false;
    }
    const table = deps.rules().permissions.find((each) => each.name === name)?.table;
    if (table === undefined) return false;
    const filter = await filterOf(name, userId, access);
    return filter.kind === "none" ? false : deps.rowInScope(table, options.id, filter);
  }

  /** Whether the person holds the permission over at least some rows: for a menu or a button, never to allow an action. */
  async function canSome(name: string, person: Person) {
    return (await filterOf(name, idOf(person), await accessOf(name, idOf(person)))).kind !== "none";
  }

  /**
   * Like `can`, but throws: 403 without the permission (or without the `id` a limited grant needs,
   * with a sentence that says so), 404 for a row out of reach (not confirmed to exist).
   */
  async function assertCan(name: string, person: Person, options: { id?: string | undefined } = {}) {
    const userId = idOf(person);
    const access = await accessOf(name, userId);
    if (access.kind === "none") throw new PermissionRefused(403, `This needs the permission ${name}`);
    if (access.kind === "scoped" && options.id === undefined) {
      throw new PermissionRefused(403, `${name} is limited to some rows: pass the id of the row`);
    }
    if (!(await can(name, person, options))) throw new PermissionRefused(404, "Not found");
  }

  /** The filter to add to a query so it only reaches the rows the permission allows. */
  async function scopeFor(name: string, person: Person): Promise<ScopeFilter> {
    const userId = idOf(person);
    return filterOf(name, userId, await accessOf(name, userId));
  }

  return { can, canSome, assertCan, scopeFor };
}
export type NamedPermissions = ReturnType<typeof createNamedPermissions>;
