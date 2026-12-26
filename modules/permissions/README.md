# Permissions

The roles of an application, and what each role may do on each table. It is the core of the
permission extensions (ADR 0092 of `neithly-com/neithly-studio`): Scope, Profiles and Named
permissions plug into it.

- **The rules are a file**, `data/permissions.json`, versioned with the project. Every role has a
  stable id (`r_7k2f`) and a name that can be renamed. Only the Admins and the Devs of the tool
  change what a role allows.
- **The database holds who has which role**, by role id: `permissions_user_roles`.
- **Admin** is a system role: it always exists. **User** is the default role, empty; a default
  role always exists and is never Admin.
- **One role per person.** People who had a role in `auth_users.role` keep it, by name, once, at the
  first start; everyone else has the default role.
- **Roles form a tree** under Admin. A person of a role may give and take away the roles placed
  below it, never its own, one above it, or one on another branch; Admin is given by an Admin alone;
  no one changes their own role; the last Admin is never taken away.
- **A right that is not written is refused.** An invalid or missing file makes the application
  refuse to start: nothing is ever opened by an error.

These roles are the ones of the generated application, not those of the tool's own accounts.

Status: the file, the roles provider (`api.roles@1`) and the rules for giving a role. The screens,
the rights per table and the flowchart blocks come next.
