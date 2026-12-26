import { ADMIN_ID, isBelow, type Permissions } from "./permissions-file";

/** What the answer needs of the database: a fake one tests the rules without any. */
export interface RolesStore {
  /** Once per environment: gives each person the role `auth_users.role` named, by id (ADR 0092). */
  copyOldRolesOnce(idOfName: (name: string) => string | undefined): Promise<void>;
  /** The id of the role the person was given, or null. */
  roleIdOf(userId: string): Promise<string | null>;
  /** How many people have the role of that id, by their row. */
  countWithRole(roleId: string): Promise<number>;
  /** Writes the id of the role of a person, or deletes it with null. */
  writeRoleId(userId: string, roleId: string | null): Promise<void>;
  /**
   * Runs `work` alone: no other call of this kind runs at the same time, on any process that shares
   * the database. What reads the number of Admins and then writes must not interleave with another
   * that does the same. `work` is given a store that reads and writes through the one connection
   * the lock is held on, and must use only it: a second connection taken while others wait for
   * the lock would starve the pool. Absent: `work` runs on this store, as in a test of one call.
   */
  serialized?<T>(work: (store: RolesStore) => Promise<T>): Promise<T>;
}

const alone = <T>(store: RolesStore, work: (store: RolesStore) => Promise<T>) =>
  store.serialized ? store.serialized(work) : work(store);

/**
 * The role of a person by its id: the default role for a person with no row, the role of the file
 * for one it still has, and none (closed, with a line in the log) for a row that names a role the
 * file does not have. That is a name an old column had and the file lacks, or a role taken out by
 * hand: such a person never falls back on the default role, nothing opens by it (ADR 0092).
 */
function roleFor(file: Permissions, id: string | null) {
  if (id === null) return file.roles.find((role) => role.id === file.defaultRole);
  const found = file.roles.find((role) => role.id === id);
  if (!found) {
    console.error(
      `The role ${id} of a person is not in permissions.json: they have no role until one is given`,
    );
  }
  return found;
}

/**
 * The role a person has, by name (the code of the project uses names): the one they were given if
 * the file still has it, the default role (never Admin) for one with no row, and none for a role
 * the file no longer has (ADR 0092).
 */
export async function roleOf(
  file: Permissions,
  store: RolesStore,
  userId: string,
): Promise<string | null> {
  await store.copyOldRolesOnce((name) => file.roles.find((role) => role.name === name)?.id);
  return roleFor(file, await store.roleIdOf(userId))?.name ?? null;
}

/**
 * The role of a person by its stable id, and whether it passes every rule on data: the Admin of the
 * application, while the file keeps `adminBypass`. For the extensions that decide on rights.
 */
export async function roleRefOf(
  file: Permissions,
  store: RolesStore,
  userId: string,
): Promise<{ id: string; bypass: boolean } | null> {
  await store.copyOldRolesOnce((name) => file.roles.find((role) => role.name === name)?.id);
  const found = roleFor(file, await store.roleIdOf(userId));
  if (!found) return null;
  return { id: found.id, bypass: found.id === ADMIN_ID && file.adminBypass };
}

/**
 * Gives a person a role by its name, or takes it away (they then have the default role). A name the
 * file does not have is refused with a sentence, and nothing is written.
 */
export async function giveRole(
  file: Permissions,
  store: RolesStore,
  userId: string,
  name: string | null,
) {
  await store.copyOldRolesOnce((each) => file.roles.find((role) => role.name === each)?.id);
  if (name === null) return store.writeRoleId(userId, null);
  const role = file.roles.find((each) => each.name === name);
  if (!role) throw new Error(`No role ${name}`);
  await store.writeRoleId(userId, role.id);
}

/** The caller of a block: who the request says it is. Never taken from the input of the block. */
export interface RoleCaller {
  id: string;
}

/**
 * Gives a person a role, or takes it away, on behalf of a person who is signed in (ADR 0092). The
 * rules, each tested: no one without a caller; no one changes their own role; the caller may give
 * the new role and take away the one the person has when each is placed below its own role in the
 * tree (Admin is the root: it may give any; Admin is given by an Admin alone); the last Admin is never taken away. Every refusal is a sentence and writes nothing.
 */
export async function giveRoleAs(
  file: Permissions,
  store: RolesStore,
  caller: RoleCaller | null,
  userId: string,
  name: string | null,
) {
  if (caller === null) throw new Error("A role is never given without a signed-in person");
  if (caller.id === userId) throw new Error("No one changes their own role");
  await store.copyOldRolesOnce((each) => file.roles.find((role) => role.name === each)?.id);
  return alone(store, (held) => giveRoleAlone(file, held, caller, userId, name));
}

/** The reads, the rules and the write of `giveRoleAs`, which no other call interleaves with. */
async function giveRoleAlone(
  file: Permissions,
  store: RolesStore,
  caller: RoleCaller,
  userId: string,
  name: string | null,
) {
  const find = (id: string | null) => file.roles.find((role) => role.id === id);
  const standard = find(file.defaultRole)!;
  const mine = find(await store.roleIdOf(caller.id)) ?? standard;
  const current = find(await store.roleIdOf(userId)) ?? standard;
  const next = name === null ? standard : file.roles.find((role) => role.name === name);
  if (!next) throw new Error(`No role ${name}`);
  if (mine.id !== ADMIN_ID) {
    // Only the roles placed below the caller's own, never its own, one above it or on another branch.
    if (next.id === ADMIN_ID) throw new Error("Admin is given by an Admin alone");
    // The default role stands apart, at the bottom of the tree: everyone starts there, so a role
    // that can give another can also move a person from it and back to it.
    const givesAny = file.roles.some((role) => isBelow(file.roles, role.id, mine.id));
    if (next.id === standard.id) {
      if (!givesAny) throw new Error(`The role ${mine.name} gives no role`);
    } else if (!isBelow(file.roles, next.id, mine.id)) {
      throw new Error(`The role ${mine.name} may not give ${next.name}: it is not below it`);
    }
    // Giving replaces: the one they have goes away, which the caller must be allowed too. The
    // default role is what a person has with none, and taking it away needs no right.
    if (current.id !== standard.id && !isBelow(file.roles, current.id, mine.id)) {
      throw new Error(`The role ${mine.name} may not take away ${current.name}: it is not below it`);
    }
  }
  if (current.id === ADMIN_ID && next.id !== ADMIN_ID && (await store.countWithRole(ADMIN_ID)) <= 1) {
    throw new Error("The last Admin is never taken away");
  }
  await store.writeRoleId(userId, name === null ? null : next.id);
}
