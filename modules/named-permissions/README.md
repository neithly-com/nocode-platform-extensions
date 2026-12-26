# Named permissions

Permissions for actions, such as `orders.cancel` or `delivery.cancel`, given to roles or profiles,
with a scope when the table has one, and required by a route, a workflow or code (ADR 0092 of
`neithly-com/neithly-studio`).

It works with the Permissions core alone. Profiles adds grants to profiles, and Scope makes `own` and
`group` mean something; neither is needed.

## The rules are a file

`data/named-permissions.json` is versioned with the project and goes from Dev to Production by a
merge. The database holds nothing of this extension: who has which role or profile belongs to
Permissions and Profiles. Ids are stable, names can be renamed.

```json
{
  "version": 1,
  "permissions": [{ "id": "np_8k2f", "name": "orders.cancel", "table": "orders" }],
  "roles": { "r_manager": { "np_8k2f": "group" } },
  "profiles": { "pf_courier": { "np_8k2f": "own" } }
}
```

A cell holds one value: `all`, `group` or `own` (a scope), `denied` (a role only) or `none`.

Only an Admin or a Dev of the tool changes it, on a branch: no user of the application, not even its
Admin, gives a right.

## How it decides

- An unknown permission refuses everyone, and `check` reports it.
- Admin passes when the core says Admin passes every rule.
- The role wins: if it writes allow or deny for the permission, that is the answer. Only when it
  writes nothing do the profiles decide, and a profile only grants, so taking one away can only close.
- A scope that cannot apply (Scope not installed) closes: the grant stays written and refuses.
- Removing the extension never opens a route: `@Requires` is gone from the code with it, and a route
  that still asks refuses everyone. A broken or missing file stops the application from starting.

## In code

```ts
// `@Requires` and `@ForUser()` work in either order.
@Post("/orders/:id/cancel")
@ForUser()
@Requires("orders.cancel", { idParam: "id" })
async cancel(@Param("id") id: string, @Caller() user: CurrentUser) {
  await assertCan("orders.cancel", user, { id }); // 403 without it, 404 for a row out of reach (a `@Requires` route answers the same)
  return this.workflows.run(CancelOrderWorkflow, { id }, user);
}
```

`can(name, user, { id? })`, `assertCan(...)` and `scopeFor(name, user)` come from
`createNamedPermissions` (`namedPermissionsOf(services)` in an application). `can` without `id`
answers whether the person holds the permission over some rows; `scopeFor` gives the filter to add to
a query. The block **Check a permission** does the same in a workflow, and stops the run with a 403
when *Required* is on.

## The screen

The tab "Named permissions" (`permissions#tabs.tab@1`) is a grid: one row per permission, one column
per role (read from the Permissions document `permissions.json`) and per profile (`profiles.json`),
written into `named-permissions.json` by stable id. Both documents must declare `"shared": true` to
be read; without them the grid shows no columns. Texts are `locales/en.json` and `locales/fr.json`.
