import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { dbOf, profilesOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { peopleOfProfile } from "./profiles-of";

// Reads only: allowed in any workflow. A profile that does not exist has no people.
export default defineNode({
  name: { en: "People of a profile", fr: "Personnes d'un profil" },
  description: {
    en: "Lists the ids of the people who hold a profile.",
    fr: "Donne les identifiants des personnes qui ont un profil.",
  },
  category: "auth",
  icon: "users",
  input: z.object({ profile: z.string() }),
  output: z.object({ users: z.array(z.string()) }),
  run: async ({ profile }, context) => ({
    users: await peopleOfProfile(drizzleStore(dbOf(context)), profilesOf(context), profile),
  }),
});
