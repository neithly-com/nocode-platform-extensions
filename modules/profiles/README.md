# Profiles

Business profiles (Seller, Courier, Accounting) on top of the roles of the Permissions extension
(ADR 0092 of `neithly-com/neithly-studio`). A person has **one role** and may have **several profiles**.

- **The profiles are a file of the project**, `data/profiles.json`, versioned with the code:
  each profile with a stable `id`, a `name`, `parent`, `autoGive`, `availableFor`, `givenByRoles`, and the `rules` by table, profile id and action (the one value is `granted`). Only "who has which profile"
  (`profiles_user_profiles`, by profile id) is in the database.
- **The role wins**, per table and action. When the role writes nothing, the profiles decide: the
  rights of the profiles add up; a profile can only grant, never refuse (`src/decide.ts`).
- **A profile that leaves the file** keeps its rows, gives nothing, and counts again if it comes back; renaming one keeps who has it.
- **Removing this extension never opens anything**: the role alone decides again.
- **Profiles form a tree** (`parent`). A profile gives and takes away those strictly below it, and a
  role listed in `givenByRoles` does the same for that profile and everything under it; the powers of
  several profiles add up and the Admin of the application gives any. Never to oneself.
- **Available for** (`availableFor`, role ids; absent = every role): a profile is not given to a person
  whose role is not listed, by screen, block or automatically. If the role or the list changes, the
  profile stays attributed but is inactive: no right.
- **From a workflow with no one signed in**, only a profile with `autoGive` changes. Nobody in the
  application changes the detail of the permissions: only the Admins and Devs of the tool, in the files
  (`src/profiles-file.ts`).

In a flowchart: "Check a profile", "People of a profile", "Give a profile", "Take a profile away" (the last two refuse with a 403 or 404). In code: `hasProfile`, `profilesOf`.

Screens: `screens/profiles.screen.json` (the tree of profiles, with the name and "can be given automatically"), `screens/profile-columns.screen.json` adds the profile columns to the matrix of Permissions (`permissions#matrix.column@1`), texts in `locales/`.

Status: the file format and its check, the decision rule, the change rule, the four blocks and the
two screens. `data/profiles.json` is built into the application (an import, not a read at run time, so
it still works once the application is bundled) and read once; an invalid file makes the blocks and the
service fail, which closes. `PROFILES_FILE` reads another file, for tests. The screen picks the roles of "available for" and "given by" in the roles of the core, and asks a confirmation
before a profile is removed (its rules go with it).
Needs the Permissions core (`requires`). Tests: `node --test modules/profiles/src/*.test.ts`.
