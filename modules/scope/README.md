# Scope

Which **rows** a person sees or changes: all of them, those of their group, or their own. It is one of
the permission extensions (ADR 0092 of `neithly-com/neithly-studio`) and needs the **Permissions** core,
whose roles it reads. It never opens more than the core allows: a table that Scope protects is closed to
a role with no rule on it, and removing Scope closes, never opens.

## Where the rules live

`data/scope.json` is a **file of the project**, like the one of the core: versioned with the code, it goes
from Dev to Production by a merge. It is read at start; a file that is invalid or missing refuses to start the
application, and nothing is ever opened by an error. Roles are keyed by their **stable id** in
`data/permissions.json` (`r_7k2f`), so a renamed role loses no one. The database keeps only the groups,
their tree and their members (`scope_groups`, `scope_group_paths`, `scope_user_groups`).

```json
{
  "version": 1,
  "groups": { "source": "table", "peopleTable": null, "peopleIdColumn": null, "peopleGroupColumn": null, "hierarchical": true },
  "tables": { "orders": { "ownerColumn": "owner_id", "groupColumn": "team_id" } },
  "profileRules": { "orders": { "p_courier": { "row": "group" } } },
  "rules": {
    "orders": {
      "r_manager": { "row": "group+1", "read": "all" },
      "r_seller": { "row": "own" }
    }
  }
}
```

## How a rule reads

A rule is made for a **role** on a **protected table** (one listed in `tables`):

- the scope of the line (`row`): `all`, `group` or `own`;
- optionally one scope per **action** (`read`, `create`, `update`, `delete`), which wins over the line.
  Without its own, an action takes the scope of the line. Nothing written is closed.
- With `group`, the **levels** (at most 3): `0` is their own group (**n**), `+x` their group and the
  sub-groups down to x levels below (**n+x**), `-x` their group and the groups up to x levels above
  (**n−x**).

A protected table says whose a row is: an **owner column** (the id of the person) and/or a **group
column**. `settingsProblems` refuses a rule the table or the groups cannot carry out, and names each fault
with its path; the screens call it before they write the file. A person with no role, or a role with no
rule, has no row. The core works out whether the person is an Admin and whether "Admin passes over" is on,
and hands Scope `bypass`: Scope never reads the roles itself.

## With Profiles

A person has one role and may have several profiles (ADR 0092). The role wins: when it writes a verdict for
the table and the action, its scope is the one. When it writes none, the profiles decide, and the scope of
the right is the one **the profiles write** (`profileRules`, by profile id, in the same file), never the
role's. Rules to keep nothing from opening by surprise:

- a profile with no rule for the table grants the right and **no row**: closed, like a role with none;
- the scopes of several profiles **add up** (their rows are those of any of them; `all` absorbs the rest),
  as their rights do, so taking a profile away can only close;
- only the profiles whose grant counted are asked: a profile that grants nothing for this action adds nothing.

The core passes `grantedBy: { by: "role" }` or `{ by: "profiles", profileIds }` with the question.

## Blocks and code

Two read-only blocks, allowed in any workflow (mockups 11 and 12 of the owner): **Group of a person**
(`userId` → `groupIds`, empty without a person) and **Row in scope** (person, table, action, row id →
`inScope`; false with no person, no rule, no row, a table with no single primary key; it answers by the
rules only, the Admin bypass stays the core's). In code, the same through the `scope` service
(`scopeOf`, `filterFor`).

## For other extensions

`filterServiceFor(db, settings)` gives `filterFor({ userId, table, scope })`: the rows a person reaches under a
scope code (`own`, `group+1`…) given by an extension that holds its own scopes, such as the named permissions.
It reads the table's columns and the groups, not the rules of roles and profiles. A table Scope does not
protect is not narrowed; a code that is not one is closed. How it is lent to the other extensions (the
services of the application) is the core's to decide.

## Adding Scope to a project that has rights

Without a rule a protected table is closed, so adding Scope would take every row from everyone at once.
`settingsForExistingRights({ permissions, profiles })` (the `rules` of the two files, `granted` per table, holder id and action) writes "all" for each granted right,
in the changes of the branch where the person sees it: nothing changes until they narrow a scope
themselves. A screen always writes a right and its scope together; a right with no scope, which only a
hand-edited file can make, gives no row, and `rightsWithoutScope(files, settings)` names each one for the
screen and for `check`.

## Where the groups come from

`groups.source` in the file: no group (and "group" is not offered); a **column of the table of the
people** (`peopleTable`, `peopleIdColumn`, `peopleGroupColumn`); or **a table of groups**
(`scope_user_groups`, several groups for a person). With `hierarchical`, a group may have a parent
(`scope_groups.parent_id`): no cycle, at most 10 levels below a root (the rules still ask for n±x up to 3),
checked in a transaction under a lock. The package keeps a table of paths (`scope_group_paths`), so that
n±x is one indexed read.

## In code

The core exports the three functions an application calls, the same with or without Scope, all
asynchronous: `scoped(table, user, action = "read")`, `inScope(table, user, action, id)` and
`canWrite(table, user, action, values)`. Scope fills the hook `permissions.scope@1` with
`resolverFor(db, settings)`: `resolve({ userId, roleId, table, action, bypass, grantedBy })` gives `all`, `none`,
`own(column, userId)` or `group(column, groups)`. `conditionOf`, `rowInDecision` and `valuesInDecision`
turn that answer into the condition of a query, the check of one row and the check of the values of a
write: the core builds its functions with them.

```ts
await db.update(orders).set(patch).where(and(eq(orders.id, id), await scoped(orders, user, "update")));
```

## Speed

Measured on PostgreSQL 16, 2 and 10 million rows (and, for a tree 10 levels deep of 2 047 groups and 20 481 paths on 2 million rows: the groups of a person in 0.05 to 0.07 ms, a page of 50 in 0.3 ms with an index, an exact count of 14 600 rows in 56 ms): with the scope column indexed a page costs under 7 ms;
without an index "their own" takes 283 ms a page at 2 million rows. `missingIndexes(db, settings)` lists the
protected tables of 100 000 rows or more whose scope column starts no index, for the check of the project.
The groups are resolved once per request (0.08 ms) from the table of paths: never by a recursion at each
call, which measured three times slower.

## Tests

`src/*.test.ts` run without a database. `integration/*.db-test.ts` run against a PostgreSQL
(`scripts/integration-setup.sh`, then `PGURL=… node --import ./scripts/resolve-ts.mjs --test …`): they prove
that a row out of scope is not read, not changed and not deleted.

## Screens

- `screens/scope.screen.json`: the page "Scope" (where the groups come from, the hierarchy).
- `screens/scope-cell.screen.json`: at `permissions#matrix.cell@1`, a `choice-group` in the menu of each right of
  the grid of the core. It writes one value, the scope code, in `data/scope.json` at
  `rules.{row}.{column}.{field}` (table, role or profile id, action: the order of the two files of the core and of Profiles) and its mark shows on the icon: `●` all,
  `▲` group (n, n±x), `■` their own. The scope comes from Scope, not from the core.

- `screens/scope-row.screen.json`: at `permissions#matrix.row@1`, the same choice for the scope of the whole
  line of a role and a table (the pastille), written at `rules.{row}.{column}.row`.

Their texts are keys of `locales/en.json` and `locales/fr.json` (ADR 0090); all pass the check of the
screens branch with no error and no warning.

A scope is one value, a **code**: `all`, `own`, `group` (n), `group+1` to `group+3` (n+x), `group-1` to
`group-3` (n−x).

Status: the rules file, the resolver, the groups and their tree, the queries and the screens. The hook is
not wired yet (the core declares `permissions.scope@1`); the flowchart blocks come next.
