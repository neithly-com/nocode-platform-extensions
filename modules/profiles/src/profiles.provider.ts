import { defineProvider } from "@repo/extension-sdk";

import { dbOf, profilesOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { activeProfileIds, grant, grantFor } from "./profiles-file";

/**
 * Lent to the other extensions that declared this one in `requires` or `integrates`, at
 * `api.services@1`: they read it with `context.use("neithly-com--profiles")`. The Permissions core
 * asks `grant` only when the role has no verdict. An error is not caught: the core refuses.
 */
export default defineProvider({
  kind: "service",
  name: "profiles",
  build: (context) => ({
    grant: (asked: Parameters<typeof grant>[2]) =>
      grant(drizzleStore(dbOf(context)), profilesOf(context), asked),
    /** The same rule with the profiles given, not those of a person: the simulation of the core. */
    grantFor: (asked: Parameters<typeof grantFor>[1]) => grantFor(profilesOf(context), asked),
    /** The ids of the profiles that count for the role of the person, the same as `grant` reads. */
    profileIdsOf: (userId: string, roleId: string | null) =>
      activeProfileIds(drizzleStore(dbOf(context)), profilesOf(context), userId, roleId),
  }),
});
