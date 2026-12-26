// Scope against a real PostgreSQL (`scripts/integration-setup.sh`, then `PGURL=postgres://… node --test`).
// What is proved here is the one thing that matters: a row out of a person's scope is not read, not
// changed and not deleted, by the same conditions an application writes in its queries.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { and, eq, getTableName, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { snakeCase, text, uuid } from "drizzle-orm/pg-core";
import { pushSchema } from "drizzle-kit/api-postgres";
import pg from "pg";

import { scopeGroupPaths } from "../src/group-paths.table.ts";
import { scopeGroups } from "../src/groups.table.ts";
import { scopeUserGroups } from "../src/user-groups.table.ts";
import { groupAdmin, TreeRefused } from "../src/group-admin.ts";
import { missingIndexes, warnMissingIndexes } from "../src/index-check.ts";
import type { Action, Question } from "../src/resolve.ts";
import { decideForGroup, kindOf } from "../src/resolve.ts";
import { drizzleStore } from "../src/drizzle-store.ts";
import { rowInDecisionByName } from "../src/in-scope.ts";
import { conditionOf, filterServiceFor, resolverFor, rowInDecision, valuesInDecision } from "../src/scope.ts";
import { decide as decideRight, type RoleVerdict } from "../../profiles/src/decide.ts";
import { parseSettings, settingsProblems } from "../src/settings.ts";

const orders = snakeCase.table("orders", {
  id: uuid().primaryKey().defaultRandom(),
  title: text().notNull(),
  ownerId: text(),
  teamId: text(),
});
const people = snakeCase.table("employees", { id: text().primaryKey(), teamId: text() });

const url = process.env["PGURL"];
if (url === undefined) throw new Error("PGURL is not set: the integration tests need a PostgreSQL");
const admin = new pg.Pool({ connectionString: url, max: 1 });
const databaseName = `scope_it_${process.pid}`;
// A database of its own: the schema is pushed into `public`, and dropped with the database.
const pool = new pg.Pool({ connectionString: withDatabase(url, databaseName), max: 8 });
// An idle connection cut by the drop of the database at the end is not an error of a test.
pool.on("error", () => {});
const db = drizzle({ client: pool });

function withDatabase(connection: string, name: string) {
  const parsed = new URL(connection);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

/** The roles of the people, by the id of the file of the core: the core gives this and the bypass. */
const roleOf: Record<string, string | null> = {
  ada: "r_seller", bob: "r_seller", cat: "r_manager", dan: "r_supervisor", eve: "r_nothing", root: "r_admin", hal: "r_seller", gil: "r_nothing", fay: "r_seller", stranger: null,
};
const settingsDoc = (): Record<string, any> => ({
  version: 1,
  groups: { source: "table", peopleTable: null, peopleIdColumn: null, peopleGroupColumn: null, hierarchical: true },
  tables: { orders: { ownerColumn: "owner_id", groupColumn: "team_id" } },
  rules: {
    orders: {
      r_seller: { row: "own" },
      // The Manager reads the whole table but changes only what is in the group, with a level below.
      r_manager: { row: "group+1", read: "all" },
      r_supervisor: { row: "group-1" },
    },
  },
});
let settings = parseSettings(JSON.stringify(settingsDoc()));
let adminBypass = true;
let resolve = resolverFor(db as never, settings);
const use = (doc: Record<string, any>) => {
  settings = parseSettings(JSON.stringify(doc));
  resolve = resolverFor(db as never, settings);
};
const question = (user: string, table: string, action: Action): Question => ({
  userId: user,
  roleId: roleOf[user] ?? null,
  table,
  action,
  bypass: adminBypass && roleOf[user] === "r_admin",
});
/** What the core builds over the answer of the hook: the same three functions, asynchronous. */
const scope = {
  scoped: async (table: any, user: { id: string }, action: Action = "read") =>
    conditionOf(table, await resolve(question(user.id, getTableName(table), action))),
  scopeOf: async (table: any, user: { id: string }, action: Action = "read") =>
    (await resolve(question(user.id, getTableName(table), action))).kind,
  inScope: async (table: any, user: { id: string }, action: Action, id: string) =>
    rowInDecision(db as never, table, await resolve(question(user.id, getTableName(table), action)), id),
  canWrite: async (table: any, user: { id: string }, action: "create" | "update", values: Record<string, unknown>) =>
    valuesInDecision(table, await resolve(question(user.id, getTableName(table), action)), action, values),
};
const groups = groupAdmin(db as never);
const titlesOf = async (where: ReturnType<typeof sql>) =>
  (await db.select({ title: orders.title }).from(orders).where(where).orderBy(orders.title)).map((r) => r.title);

before(async () => {
  await admin.query(`create database ${databaseName}`);
  const schema = { scopeGroups, scopeGroupPaths, scopeUserGroups, orders, people };
  const { apply } = await pushSchema(schema, db as never);
  await apply();

  // Direction > North > Lille, Paris; Lille > Sales.
  await groups.createGroup("dir", "Direction");
  await groups.createGroup("north", "North", "dir");
  await groups.createGroup("lille", "Lille", "north");
  await groups.createGroup("paris", "Paris", "north");
  await groups.createGroup("sales", "Sales", "lille");
  await groups.createGroup("south", "South", "dir");
  await db.insert(scopeUserGroups).values([
    { userId: "ada", groupId: "lille" },
    { userId: "bob", groupId: "paris" },
    { userId: "cat", groupId: "north" },
    { userId: "dan", groupId: "lille" },
    { userId: "dan", groupId: "south" }, // several groups for one person
  ]);

  await db.insert(orders).values([
    { title: "ada-lille", ownerId: "ada", teamId: "lille" },
    { title: "bob-paris", ownerId: "bob", teamId: "paris" },
    { title: "bob-lille", ownerId: "bob", teamId: "lille" },
    { title: "ada-sales", ownerId: "ada", teamId: "sales" },
    { title: "x-south", ownerId: "zed", teamId: "south" },
    { title: "x-dir", ownerId: "zed", teamId: "dir" },
    { title: "x-north", ownerId: "zed", teamId: "north" },
    { title: "x-none", ownerId: null, teamId: null },
  ]);
});

after(async () => {
  await pool.end();
  await admin.query(`drop database ${databaseName} with (force)`);
  await admin.end();
});

const all = async () => (await titlesOf(sql`true`)).length;

test("their own: a person reads only the rows that are theirs", async () => {
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "ada" })), ["ada-lille", "ada-sales"]);
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "bob" })), ["bob-lille", "bob-paris"]);
});

test("their own: a row of someone else is not changed, not deleted, not found by id", async () => {
  const [target] = await db.select().from(orders).where(eq(orders.title, "bob-lille"));
  const ada = { id: "ada" };
  const updated = await db
    .update(orders)
    .set({ title: "taken" })
    .where(and(eq(orders.id, target!.id), await scope.scoped(orders, ada, "update")))
    .returning();
  assert.equal(updated.length, 0);
  const deleted = await db
    .delete(orders)
    .where(and(eq(orders.id, target!.id), await scope.scoped(orders, ada, "delete")))
    .returning();
  assert.equal(deleted.length, 0);
  assert.equal(await scope.inScope(orders, ada, "read", target!.id), false);
  const [still] = await db.select().from(orders).where(eq(orders.id, target!.id));
  assert.equal(still?.title, "bob-lille");
  // Her own row, with the same conditions, goes through.
  const [mine] = await db.select().from(orders).where(eq(orders.title, "ada-lille"));
  assert.equal(await scope.inScope(orders, ada, "read", mine!.id), true);
  const changed = await db
    .update(orders)
    .set({ title: "ada-lille" })
    .where(and(eq(orders.id, mine!.id), await scope.scoped(orders, ada, "update")))
    .returning();
  assert.equal(changed.length, 1);
});

test("their own: a row cannot be created for someone else, nor handed over", async () => {
  const ada = { id: "ada" };
  assert.equal(await scope.canWrite(orders, ada, "create", { title: "t", ownerId: "ada" }), true);
  assert.equal(await scope.canWrite(orders, ada, "create", { title: "t", ownerId: "bob" }), false);
  assert.equal(await scope.canWrite(orders, ada, "create", { title: "t" }), false);
  assert.equal(await scope.canWrite(orders, ada, "update", { ownerId: "bob" }), false);
  assert.equal(await scope.canWrite(orders, ada, "update", { title: "only the title" }), true);
});

test("group, n+1: the group and the sub-groups one level below, and nothing else", async () => {
  // cat is in North: North, Lille, Paris (not Sales, not Direction, not South).
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "cat" }, "update")), [
    "ada-lille",
    "bob-lille",
    "bob-paris",
    "x-north",
  ]);
});

test("a per-action scope wins over the line: reads all, changes only the group", async () => {
  const cat = { id: "cat" };
  assert.equal(await all(), 8);
  assert.equal((await titlesOf(await scope.scoped(orders, cat, "read"))).length, 8);
  assert.equal(await scope.scopeOf(orders, cat, "read"), "all");
  assert.equal(await scope.scopeOf(orders, cat, "delete"), "group");
  const [south] = await db.select().from(orders).where(eq(orders.title, "x-south"));
  const gone = await db.delete(orders).where(and(eq(orders.id, south!.id), await scope.scoped(orders, cat, "delete"))).returning();
  assert.equal(gone.length, 0);
});

test("group, n-1: the group and the one above, several groups for a person added up", async () => {
  // dan is in Lille (above: North) and South (above: Direction).
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "dan" })), [
    "ada-lille",
    "bob-lille",
    "x-dir",
    "x-north",
    "x-south",
  ]);
});

test("closed: no role, a role with no rule, a rule on another table, and null scope columns", async () => {
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "stranger" })), []);
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "eve" })), []);
  // A row with no owner and no group is in no one's scope.
  for (const [user, action] of [["ada", "read"], ["bob", "read"], ["cat", "update"], ["dan", "read"]] as const) {
    assert.ok(!(await titlesOf(await scope.scoped(orders, { id: user }, action))).includes("x-none"));
  }
});

test("a table that is not protected is not narrowed; an Admin passes over the rules", async () => {
  assert.equal(await scope.scopeOf(people, { id: "eve" }), "all");
  assert.equal(await scope.scopeOf(orders, { id: "root" }, "delete"), "all");
});

test("Admin passes over the rules with the option on; with it off it follows them like anyone", async () => {
  assert.equal(await scope.scopeOf(orders, { id: "root" }, "update"), "all");
  adminBypass = false;
  try {
    // The Admin has no rule of its own in the file: with no bypass it reaches no row, never more.
    assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "root" }, "read")), []);
    const doc = settingsDoc();
    doc.rules.orders.r_admin = { row: "own" };
    use(doc);
    assert.equal(await scope.scopeOf(orders, { id: "root" }, "update"), "own");
  } finally {
    adminBypass = true;
    use(settingsDoc());
  }
  assert.equal(await scope.scopeOf(orders, { id: "root" }, "update"), "all");
});

test("a document that cannot work is refused: nothing starts on it, nothing is opened by it", async () => {
  const doc = settingsDoc();
  doc.rules.orders.r_seller.read = "group+4";
  doc.tables['orders"; drop table orders; --'] = { ownerColumn: "owner_id" };
  assert.ok(settingsProblems(doc).length >= 2);
  assert.throws(() => parseSettings(JSON.stringify(doc)), /not valid/);
  // The application keeps no earlier answer: a role the file no longer names has no row.
  const gone = settingsDoc();
  delete gone.rules.orders.r_seller;
  use(gone);
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "ada" })), []);
  use(settingsDoc());
});

test("moving a group changes who sees what, at once", async () => {
  // Paris moves under South: cat (North, n+1) no longer reaches it.
  await groups.moveGroup("paris", "south");
  assert.ok(!(await titlesOf(await scope.scoped(orders, { id: "cat" }, "update"))).includes("bob-paris"));
  await groups.moveGroup("paris", "north");
  assert.ok((await titlesOf(await scope.scoped(orders, { id: "cat" }, "update"))).includes("bob-paris"));
});

test("the tree refuses a cycle and a tree that is too tall, and keeps what it had", async () => {
  await assert.rejects(groups.moveGroup("dir", "sales"), (e) => e instanceof TreeRefused && e.reason === "cycle");
  // Ten levels below a root are allowed, the eleventh is refused with a message that says the limit.
  let parent = "sales"; // dir > north > lille > sales: 3 levels
  for (let level = 4; level <= 10; level++) {
    await groups.createGroup(`deep${level}`, `Deep ${level}`, parent);
    parent = `deep${level}`;
  }
  await assert.rejects(
    groups.createGroup("deep11", "Deep 11", parent),
    (e) => e instanceof TreeRefused && e.reason === "too-deep" && /at most 10 levels/.test(e.message),
  );
  // A person at the root still sees n+3 and no more, however tall the tree below.
  await db.insert(scopeUserGroups).values({ userId: "hal", groupId: "dir" });
  const wide = settingsDoc();
  wide.rules.orders.r_seller.read = "group+3";
  use(wide);
  await db.insert(orders).values([
    { title: "d-sales", ownerId: "q", teamId: "sales" },
    { title: "d-deep4", ownerId: "q", teamId: "deep4" },
  ]);
  const seen = await titlesOf(await scope.scoped(orders, { id: "hal" }));
  assert.ok(seen.includes("d-sales") && !seen.includes("d-deep4"));
  await db.delete(scopeUserGroups).where(eq(scopeUserGroups.userId, "hal"));
  use(settingsDoc());
  await db.delete(orders).where(sql`title in ('d-sales','d-deep4')`);
  await assert.rejects(groups.deleteGroup("north"), (e) => e instanceof TreeRefused && e.reason === "has-children");
  const [{ n }] = (await db.execute(sql`select count(*)::int as n from scope_group_paths`)).rows as { n: number }[];
  // 6 groups: 6 at 0, 5 at 1 (north, south, lille, paris, sales...), ... counted by the builder.
  assert.ok(n > 6);
});

test("two moves at once that would make a cycle together: one is refused", async () => {
  await groups.createGroup("a", "A");
  await groups.createGroup("b", "B");
  const results = await Promise.allSettled([groups.moveGroup("a", "b"), groups.moveGroup("b", "a")]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
});

test("the groups can come from a column of the table of the people", async () => {
  await db.insert(people).values([{ id: "gil", teamId: "paris" }]);
  const doc = settingsDoc();
  doc.groups = { source: "column", peopleTable: "employees", peopleIdColumn: "id", peopleGroupColumn: "team_id", hierarchical: true };
  doc.rules.orders.r_nothing = { row: "group" };
  use(doc);
  assert.deepEqual(await titlesOf(await scope.scoped(orders, { id: "gil" })), ["bob-paris"]);
  // A name that is not a plain identifier never reaches a query: the document is refused, and a
  // settings object built by hand is refused where it is used.
  doc.groups.peopleTable = 'employees"; drop table orders; --';
  assert.throws(() => parseSettings(JSON.stringify(doc)), /peopleTable/);
  settings = doc as never;
  resolve = resolverFor(db as never, settings);
  await assert.rejects(scope.scoped(orders, { id: "gil" }));
  assert.ok((await all()) > 0);
  use(settingsDoc());
});

test("a big table with no index on its scope column is reported, one with an index is not", async () => {
  await db.execute(sql`create table big (id serial primary key, owner_id text, team_id text)`);
  await db.execute(sql`insert into big (owner_id, team_id) select 'u' || (i % 500), 't' || (i % 50) from generate_series(1, 5000) i`);
  await db.execute(sql`create index on big (team_id, id)`);
  await db.execute(sql`analyze big`);
  const doc = settingsDoc();
  doc.tables.big = { ownerColumn: "owner_id", groupColumn: "team_id" };
  use(doc);
  assert.deepEqual(await missingIndexes(db as never, settings, 1000), [{ tableName: "big", column: "owner_id", rows: 5000 }]);
  await db.execute(sql`create index on big (owner_id)`);
  assert.deepEqual(await missingIndexes(db as never, settings, 1000), []);
  // Small tables are not asked for one.
  assert.deepEqual(await missingIndexes(db as never, settings), []);
});

// ----- Scope with Profiles: a profile grants, the role wins, then the scope filters the rows -----

/**
 * What the core does with the two extensions: the role's verdict for (table, action) if it writes one,
 * else the profiles' grants (`decide` of Profiles); then Scope says which rows, from the role's rules
 * when the role granted, from the rules of the granting profiles when profiles did.
 */
const verdicts: Record<string, Record<string, RoleVerdict>> = {
  r_clerk: { "orders:read": undefined, "orders:update": undefined, "orders:delete": "deny" },
  r_sales: { "orders:read": "allow", "orders:update": "allow" },
};
const grants: Record<string, Record<string, boolean>> = {
  p_seller: { "orders:read": true, "orders:update": false },
  p_courier: { "orders:read": true, "orders:update": true },
  p_bare: { "orders:read": true },
};
async function rowsOf(user: string, role: string, profileIds: string[], action: Action) {
  const key = `orders:${action}`;
  const verdict = verdicts[role]?.[key];
  const granting = profileIds.filter((id) => grants[id]?.[key] === true);
  if (!decideRight(verdict, profileIds.map((id) => grants[id]?.[key] === true))) return "refused" as const;
  const grantedBy = verdict !== undefined ? ({ by: "role" } as const) : ({ by: "profiles", profileIds: granting } as const);
  const decision = await resolve({ userId: user, roleId: role, table: "orders", action, bypass: false, grantedBy });
  return titlesOf(conditionOf(orders, decision));
}
const withProfiles = () => {
  const doc = settingsDoc();
  doc.rules.orders.r_clerk = { row: "all" }; // would open everything if it leaked to profiles
  doc.rules.orders.r_sales = { row: "own" };
  doc.profileRules = { orders: { p_seller: { row: "own" }, p_courier: { row: "group" } } };
  use(doc);
};

test("with profiles: the role does not decide, so the profiles do, and the rows are those of THEIR scopes", async () => {
  withProfiles();
  try {
    await db.insert(scopeUserGroups).values({ userId: "pat", groupId: "lille" });
    // pat is a Clerk (the role writes nothing on read) with the Seller (own) and Courier (group) profiles.
    // Owner "pat" has no row: only the group of pat adds rows, and the clerk's `all` never leaks in.
    assert.deepEqual(await rowsOf("pat", "r_clerk", ["p_seller", "p_courier"], "read"), ["ada-lille", "bob-lille"]);
    await db.insert(orders).values({ title: "pat-own", ownerId: "pat", teamId: "south" });
    assert.deepEqual(await rowsOf("pat", "r_clerk", ["p_seller", "p_courier"], "read"), ["ada-lille", "bob-lille", "pat-own"]);
    // Only the Courier grants update, so only its scope (the group) applies: pat-own is not updatable.
    assert.deepEqual(await rowsOf("pat", "r_clerk", ["p_seller", "p_courier"], "update"), ["ada-lille", "bob-lille"]);
    await db.delete(orders).where(eq(orders.title, "pat-own"));
  } finally {
    await db.delete(scopeUserGroups).where(eq(scopeUserGroups.userId, "pat"));
    use(settingsDoc());
  }
});

test("with profiles: the role wins even when a profile is wider, and a deny stays a deny", async () => {
  withProfiles();
  try {
    await db.insert(scopeUserGroups).values({ userId: "pat", groupId: "lille" });
    // The Sales role allows read: its scope (own) applies, the Courier's group scope is not read at all.
    assert.deepEqual(await rowsOf("pat", "r_sales", ["p_courier"], "read"), []);
    await db.insert(orders).values({ title: "pat-own", ownerId: "pat", teamId: "south" });
    assert.deepEqual(await rowsOf("pat", "r_sales", ["p_courier"], "read"), ["pat-own"]);
    // The role denies delete: no profile can open it.
    assert.equal(await rowsOf("pat", "r_clerk", ["p_courier"], "delete"), "refused");
    await db.delete(orders).where(eq(orders.title, "pat-own"));
  } finally {
    await db.delete(scopeUserGroups).where(eq(scopeUserGroups.userId, "pat"));
    use(settingsDoc());
  }
});

test("with profiles: a profile with no scope rule grants the right and no row; no profile, no row", async () => {
  withProfiles();
  try {
    assert.deepEqual(await rowsOf("pat", "r_clerk", ["p_bare"], "read"), []);
    assert.equal(await rowsOf("pat", "r_clerk", [], "read"), "refused");
    // Taking the profile away only closes: the rows of the other profile remain, nothing is added.
    await db.insert(scopeUserGroups).values({ userId: "pat", groupId: "lille" });
    const both = await rowsOf("pat", "r_clerk", ["p_courier", "p_bare"], "read");
    const one = await rowsOf("pat", "r_clerk", ["p_courier"], "read");
    assert.deepEqual(both, one);
  } finally {
    await db.delete(scopeUserGroups).where(eq(scopeUserGroups.userId, "pat"));
    use(settingsDoc());
  }
});

test("the service for other extensions: rows under a scope code, over real rows", async () => {
  const filterFor = filterServiceFor(db as never, settings);
  const rowsOfCode = async (userId: string, scopeCode: string) =>
    titlesOf(conditionOf(orders, await filterFor({ userId, table: "orders", scope: scopeCode })));
  assert.deepEqual(await rowsOfCode("ada", "own"), ["ada-lille", "ada-sales"]);
  // cat is in North: North, Lille, Paris with one level below, not Sales.
  assert.deepEqual(await rowsOfCode("cat", "group+1"), ["ada-lille", "bob-lille", "bob-paris", "x-north"]);
  assert.deepEqual(await rowsOfCode("ada", "nonsense"), []);
  assert.equal((await rowsOfCode("ada", "all")).length, 8);
});

test("the block 'row in scope': a table known by name only, one query by primary key, closed on doubt", async () => {
  const name = getTableName(orders);
  const [mine] = await db.select().from(orders).where(eq(orders.title, "ada-lille"));
  const [theirs] = await db.select().from(orders).where(eq(orders.title, "bob-lille"));
  const byName = async (user: string, id: number) =>
    rowInDecisionByName(db as never, name, await resolve(question(user, name, "update")), String(id));
  assert.equal(await byName("ada", mine!.id), true);
  assert.equal(await byName("ada", theirs!.id), false);
  assert.equal(await byName("ada", 999999), false);
  // A name that is not an identifier never reaches the database as SQL.
  await assert.rejects(rowInDecisionByName(db as never, "orders; drop table orders", { kind: "all" }, "1"));
});

test("the warning at start names a big table with no index, and never throws", async () => {
  const messages: string[] = [];
  const bigOnly = { ...settings, tables: { orders: settings.tables.orders! } };
  await warnMissingIndexes(db as never, bigOnly, (message) => messages.push(message));
  // The test tables are small: nothing to say, and no error either.
  assert.deepEqual(messages, []);
  await assert.doesNotReject(warnMissingIndexes({} as never, bigOnly, () => {}));
});

test("simulation: a group reaches exactly the rows its members reach, over real rows", async () => {
  const store = drizzleStore(db as never, settings);
  // Manager: group+1 (the group and one level below). cat is alone in North.
  const byPerson = await titlesOf(conditionOf(orders, await resolve(question("cat", "orders", "update"))));
  const group = await decideForGroup(store, { groupId: "north", roleId: "r_manager", profileIds: [], table: "orders", action: "update" });
  assert.equal(group.kind, "group");
  assert.deepEqual(await titlesOf(conditionOf(orders, group as never)), byPerson);
  // Seller: own rows. The members of Lille are ada and dan: their own rows are the group's.
  const members = await decideForGroup(store, { groupId: "lille", roleId: "r_seller", profileIds: [], table: "orders", action: "read" });
  assert.equal(members.kind, "members");
  const memberIds = (members as { userIds: readonly string[] }).userIds;
  assert.deepEqual([...memberIds].sort(), ["ada", "dan"]);
  const byMembers = new Set<string>();
  for (const id of memberIds) for (const t of await titlesOf(conditionOf(orders, await resolve({ ...question(id, "orders", "read"), roleId: "r_seller", bypass: false })))) byMembers.add(t);
  const owners = await titlesOf(sql`${orders.ownerId} in (${sql.join(memberIds.map((id) => sql`${id}`), sql`, `)})`);
  assert.deepEqual(owners, [...byMembers].sort());
  assert.equal(kindOf(store, { roleId: "r_manager", profileIds: [], table: "orders", action: "read" }), "all");
  assert.equal(kindOf(store, { roleId: "r_manager", profileIds: [], table: "orders", action: "update" }), "group");
});
