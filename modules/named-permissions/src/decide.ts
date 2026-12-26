import type { NamedRules, PermissionDefinition, GrantScope } from "./rules";

/** Who is asking: their role (by stable id) and the ids of their profiles. */
export interface Subject {
  /** `bypass` is true for Admin when the core says Admin passes every rule. */
  role: { id: string; bypass: boolean } | null;
  profileIds: readonly string[];
}

/** What the rules give a person for one permission, before any row is looked at. */
export type Access =
  | { kind: "none" }
  | { kind: "all" }
  | { kind: "scoped"; scopes: readonly string[] };

const none: Access = { kind: "none" };

/**
 * A grant's scope as an access. A scope that cannot apply (Scope not installed, or no table) is
 * closed: the grant stays written and refuses, and nothing else fills its place (ADR 0092).
 */
function accessOf(
  scope: GrantScope | undefined,
  permission: PermissionDefinition,
  scopeInstalled: boolean,
): Access {
  if (scope === undefined || scope === "all") return { kind: "all" };
  if (permission.table === undefined || !scopeInstalled) return none;
  return { kind: "scoped", scopes: [scope] };
}

function merge(accesses: readonly Access[]): Access {
  if (accesses.some((each) => each.kind === "all")) return { kind: "all" };
  const scopes = new Set<string>();
  for (const each of accesses) {
    if (each.kind === "scoped") for (const scope of each.scopes) scopes.add(scope);
  }
  return scopes.size === 0 ? none : { kind: "scoped", scopes: [...scopes] };
}

/**
 * Whether a person holds a named permission, and over which rows (ADR 0092):
 * - an unknown permission is refused;
 * - Admin passes when the core says so;
 * - the role wins: if it writes allow or deny for the permission, that is the answer and the
 *   profiles are not read (a role's scope that cannot apply closes, profiles do not fill the gap);
 * - only when the role writes nothing do the profiles decide, and they only grant: their grants add
 *   up, so taking a profile away can only close access.
 */
export function decide(
  rules: NamedRules,
  name: string,
  subject: Subject,
  scopeInstalled: boolean,
): Access {
  const permission = rules.permissions.find((each) => each.name === name);
  if (!permission) return none;
  if (subject.role?.bypass) return { kind: "all" };
  const written = subject.role ? rules.roles[subject.role.id]?.[permission.id] : undefined;
  if (written === "denied") return none;
  if (written !== undefined && written !== "none") return accessOf(written, permission, scopeInstalled);
  return merge(
    subject.profileIds.flatMap((profile) => {
      const grant = rules.profiles[profile]?.[permission.id];
      return grant && grant !== "none" ? [accessOf(grant, permission, scopeInstalled)] : [];
    }),
  );
}
