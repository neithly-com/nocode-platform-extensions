export const ACTIONS = ["read", "create", "update", "delete"] as const;
export type Action = (typeof ACTIONS)[number];

export interface Profile {
  /** Stable, never the name: a profile can be renamed, and the database holds the id. */
  id: string;
  name: string;
  /** The id of the profile above, if any: a profile gives and takes away those below it. */
  parent?: string;
  autoGive: boolean;
  /** Ids of the roles a person must have to hold this profile; absent means every role. */
  availableFor?: string[];
  /** Ids of the roles that may give and take away this profile and all those below it. */
  givenByRoles: string[];
}

/**
 * `data/profiles.json`: the profiles, and the rules by table, then profile id, then action. A profile
 * can only grant, so the one value is `granted`; what is not written is not granted.
 */
export interface ProfilesFile {
  version: 1;
  profiles: Profile[];
  rules: Record<string, Record<string, Partial<Record<Action, "granted">>>>;
}

export type ReadResult = { ok: true; file: ProfilesFile } | { ok: false; errors: string[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Checks the document before the tool writes it and when the application starts: a document that is
 * not valid is refused whole, never half read, so that a wrong file never opens a right by accident.
 */
export function readProfiles(document: unknown): ReadResult {
  const errors: string[] = [];
  if (!isObject(document)) return { ok: false, errors: ["The file must be an object"] };
  if (document.version !== 1) errors.push("version must be 1");
  const profiles: Profile[] = [];
  if (!Array.isArray(document.profiles)) errors.push("profiles must be a list");
  else {
    const ids = new Set<string>();
    const names = new Set<string>();
    document.profiles.forEach((raw: unknown, index: number) => {
      const at = `profiles.${index}`;
      if (!isObject(raw)) return void errors.push(`${at} must be an object`);
      const { id, name } = raw;
      if (typeof id !== "string" || id.trim() === "" || id.length > 32)
        errors.push(`${at}.id must hold 1 to 32 characters`);
      else if (ids.has(id)) errors.push(`${at}.id ${id} is used twice`);
      else ids.add(id);
      if (typeof name !== "string" || name.trim() === "" || name.length > 64)
        errors.push(`${at}.name must hold 1 to 64 characters`);
      else if (names.has(name)) errors.push(`${at}.name ${name} is used twice`);
      else names.add(name);
      if (typeof raw.autoGive !== "boolean") errors.push(`${at}.autoGive must be true or false`);
      const roleIds = (value: unknown, field: string): string[] | undefined => {
        if (value === undefined) return undefined;
        if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value as string[];
        errors.push(`${at}.${field} must be a list of role ids`);
        return undefined;
      };
      const availableFor = roleIds(raw.availableFor, "availableFor");
      const givenByRoles = roleIds(raw.givenByRoles, "givenByRoles") ?? [];
      if (raw.parent !== undefined && typeof raw.parent !== "string")
        errors.push(`${at}.parent must be the id of a profile`);
      profiles.push({
        id: String(id),
        name: String(name),
        ...(typeof raw.parent === "string" ? { parent: raw.parent } : {}),
        autoGive: raw.autoGive === true,
        ...(availableFor ? { availableFor } : {}),
        givenByRoles,
      });
    });
    for (const profile of profiles) {
      if (profile.parent === undefined) continue;
      if (profile.parent === profile.id) errors.push(`profile ${profile.id} cannot be its own parent`);
      else if (!ids.has(profile.parent)) errors.push(`profile ${profile.id}: parent ${profile.parent} does not exist`);
      else if (isBelow(profiles, profile.parent, profile.id))
        errors.push(`profile ${profile.id}: the parents make a loop`);
    }
  }
  const rules: ProfilesFile["rules"] = {};
  if (!isObject(document.rules)) errors.push("rules must be an object");
  else
    for (const [table, byProfile] of Object.entries(document.rules)) {
      if (!isObject(byProfile)) {
        errors.push(`rules.${table} must be an object`);
        continue;
      }
      rules[table] = {};
      for (const [id, byAction] of Object.entries(byProfile)) {
        if (!profiles.some((profile) => profile.id === id))
          errors.push(`rules.${table}.${id}: no profile has this id`);
        if (!isObject(byAction)) {
          errors.push(`rules.${table}.${id} must be an object`);
          continue;
        }
        const row: Partial<Record<Action, "granted">> = {};
        for (const [action, value] of Object.entries(byAction)) {
          if (!(ACTIONS as readonly string[]).includes(action))
            errors.push(`rules.${table}.${id}.${action}: not read, create, update or delete`);
          else if (value !== "granted")
            errors.push(`rules.${table}.${id}.${action} must be "granted": a profile only grants`);
          else row[action as Action] = "granted";
        }
        (rules[table] as Record<string, typeof row>)[id] = row;
      }
    }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, file: { version: 1, profiles, rules } };
}

/** Whether `id` is strictly below `above` in the tree of profiles. Stops on a loop. */
export function isBelow(profiles: readonly Profile[], id: string, above: string): boolean {
  const seen = new Set<string>();
  let current = profiles.find((profile) => profile.id === id)?.parent;
  while (current !== undefined && !seen.has(current)) {
    if (current === above) return true;
    seen.add(current);
    current = profiles.find((profile) => profile.id === current)?.parent;
  }
  return false;
}

/** A profile is open to a role when it lists none or lists that role. */
export const availableTo = (profile: Profile, roleId: string | null): boolean =>
  profile.availableFor === undefined || (roleId !== null && profile.availableFor.includes(roleId));

/**
 * The profiles a person holds that count: still in the file, and open to their role. A held profile
 * whose role left its `availableFor` stays attributed but is inactive: no right, and `decide()`
 * never sees it.
 */
export function activeProfiles(
  file: ProfilesFile,
  heldIds: readonly string[],
  roleId: string | null,
): Profile[] {
  return file.profiles.filter((profile) => heldIds.includes(profile.id) && availableTo(profile, roleId));
}

/** For each profile the person holds, whether it grants the action on the table (for `decide`). */
export function profileGrants(
  file: ProfilesFile,
  heldIds: readonly string[],
  roleId: string | null,
  table: string,
  action: Action,
): boolean[] {
  return activeProfiles(file, heldIds, roleId).map(
    (profile) => file.rules[table]?.[profile.id]?.[action] === "granted",
  );
}

/**
 * The file without a profile: its rules go with it, and the profiles under it move up to its parent,
 * so that nobody ends up under a profile that is gone.
 */
export function withoutProfile(file: ProfilesFile, id: string): ProfilesFile {
  const parent = file.profiles.find((profile) => profile.id === id)?.parent;
  return {
    version: 1,
    profiles: file.profiles
      .filter((profile) => profile.id !== id)
      .map((profile) => {
        if (profile.parent !== id) return profile;
        const { parent: _gone, ...rest } = profile;
        return parent === undefined ? rest : { ...rest, parent };
      }),
    rules: Object.fromEntries(
      Object.entries(file.rules).map(([table, byProfile]) => [
        table,
        Object.fromEntries(Object.entries(byProfile).filter(([profileId]) => profileId !== id)),
      ]),
    ),
  };
}

/** What changing who holds a profile needs of the database. */
export interface ProfileHolders {
  add(userId: string, profileId: string): Promise<void>;
  remove(userId: string, profileId: string): Promise<void>;
}

/**
 * The person signed in whose request runs the workflow, as the Permissions core knows them: their id
 * and role come from the request, never from the input of a block. `profileIds` are the profiles they
 * hold, and `isAdmin` says their role is the Admin of the application.
 */
export interface Caller {
  id: string;
  roleId: string | null;
  isAdmin: boolean;
  profileIds: readonly string[];
}

export type Change = { done: true } | { done: false; status: 403 | 404; message: string };

/** Whether a signed-in person may give or take away a profile: by their role, or by a profile above it. */
function mayChange(file: ProfilesFile, caller: Caller, profile: Profile): boolean {
  if (caller.isAdmin) return true;
  // A role listed on a profile gives that profile and all those below it.
  const branch = file.profiles.filter((one) => one.id === profile.id || isBelow(file.profiles, profile.id, one.id));
  if (caller.roleId !== null && branch.some((one) => one.givenByRoles.includes(caller.roleId as string))) return true;
  // A profile gives and takes away those strictly below it; the powers of several profiles add up.
  return caller.profileIds.some((held) => isBelow(file.profiles, profile.id, held));
}

/**
 * Giving or taking away a profile from a workflow (the blocks of the flowchart, ADR 0092). A user of
 * the application may do it, but never change the detail of the permissions.
 * - Giving: the profile must be open to the role of the person ("available for"), by block as by
 *   screen or automatically.
 * - A signed-in person: they never change their own profiles, and must be the Admin of the application,
 *   have a role listed on the profile or a branch above it, or hold a profile above it.
 * - No one signed in (an event, a schedule): only a profile marked "can be given automatically".
 * Taking a profile away is never refused for availability: it only closes access.
 */
export async function changeProfile(
  file: ProfilesFile,
  holders: ProfileHolders,
  change: {
    action: "give" | "take";
    userId: string;
    /** The role of the person who receives or loses the profile. */
    userRoleId: string | null;
    profile: string;
    caller: Caller | null;
  },
): Promise<Change> {
  const profile = file.profiles.find((one) => one.name === change.profile);
  if (!profile) return { done: false, status: 404, message: `No profile ${change.profile}` };
  const { caller } = change;
  if (caller) {
    if (caller.id === change.userId)
      return { done: false, status: 403, message: "A person cannot change their own profiles" };
    if (!mayChange(file, caller, profile))
      return {
        done: false,
        status: 403,
        message: `Your role and profiles cannot give or take away the profile ${change.profile}`,
      };
  } else if (!profile.autoGive) {
    return {
      done: false,
      status: 403,
      message: `The profile ${change.profile} cannot be given or taken away without a signed-in person`,
    };
  }
  if (change.action === "give" && !availableTo(profile, change.userRoleId))
    return {
      done: false,
      status: 403,
      message: `The profile ${change.profile} is not available for the role of this person`,
    };
  if (change.action === "give") await holders.add(change.userId, profile.id);
  else await holders.remove(change.userId, profile.id);
  return { done: true };
}

/** What the service needs of the database. */
export interface HeldProfiles {
  profileIdsOf(userId: string): Promise<string[]>;
}

/**
 * What the profiles given grant for an action on a table, for a role: the same rule `grant` applies to
 * the profiles a person holds, asked with the profiles named (the simulation of the core picks them).
 * Only the active profiles count (open to the role); `granted` is true when at least one grants, and
 * `profileIds` are those that do, which the core hands to Scope. A profile never takes anything away.
 */
export function grantFor(
  file: ProfilesFile,
  asked: { profileIds: readonly string[]; roleId: string | null; table: string; action: Action },
): { granted: boolean; profileIds: string[] } {
  const profileIds = activeProfiles(file, asked.profileIds, asked.roleId)
    .filter((profile) => file.rules[asked.table]?.[profile.id]?.[asked.action] === "granted")
    .map((profile) => profile.id);
  return { granted: profileIds.length > 0, profileIds };
}

/**
 * What the profiles of a person grant for an action on a table, asked by the Permissions core when the
 * role has no verdict: `grantFor` with the profiles the person holds.
 */
export async function grant(
  store: HeldProfiles,
  file: ProfilesFile,
  asked: { userId: string; roleId: string | null; table: string; action: Action },
): Promise<{ granted: boolean; profileIds: string[] }> {
  return grantFor(file, { ...asked, profileIds: await store.profileIdsOf(asked.userId) });
}

/** The ids of the active profiles of a person: the same ones `grant` reads (open to their role). */
export async function activeProfileIds(
  store: HeldProfiles,
  file: ProfilesFile,
  userId: string,
  roleId: string | null,
): Promise<string[]> {
  return activeProfiles(file, await store.profileIdsOf(userId), roleId).map((profile) => profile.id);
}

/** A refusal with the HTTP status the route answers: 403 for no right, 404 for an unknown profile. */
export class ProfileRefused extends Error {
  readonly status: 403 | 404;

  constructor(status: 403 | 404, message: string) {
    super(message);
    this.name = "ProfileRefused";
    this.status = status;
  }
}

/** What the Permissions core lends about the role of a person, by id. */
export interface RoleReader {
  roleIdOf(userId: string): Promise<{ id: string; isAdmin: boolean } | null>;
}

/**
 * The whole of the blocks "Give a profile" and "Take a profile away": the role of the receiver and that
 * of the caller are read again from the core by id (the role of the request is not trusted), then
 * `changeProfile` decides. A refusal throws `ProfileRefused`, so that the run stops with its status.
 * `caller` is the person whose request started the workflow, absent in an event or a schedule.
 */
export async function changeAs(
  file: ProfilesFile,
  store: ProfileHolders & HeldProfiles,
  roles: RoleReader,
  change: { action: "give" | "take"; user: string; profile: string; caller: { id: string } | undefined },
): Promise<{ done: true }> {
  const receiver = await roles.roleIdOf(change.user);
  let caller: Caller | null = null;
  if (change.caller) {
    const role = await roles.roleIdOf(change.caller.id);
    caller = {
      id: change.caller.id,
      roleId: role?.id ?? null,
      isAdmin: role?.isAdmin ?? false,
      profileIds: await store.profileIdsOf(change.caller.id),
    };
  }
  const result = await changeProfile(file, store, {
    action: change.action,
    userId: change.user,
    userRoleId: receiver?.id ?? null,
    profile: change.profile,
    caller,
  });
  if (!result.done) throw new ProfileRefused(result.status, result.message);
  return { done: true };
}
