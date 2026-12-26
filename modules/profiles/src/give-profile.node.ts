import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { dbOf, profilesOf, rolesOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { changeAs } from "./profiles-file";

// Changes who holds a profile: refused (403/404) by the rules of `changeProfile`, never silently.
export default defineNode({
  name: { en: "Give a profile", fr: "Donner un profil" },
  description: {
    en: "Gives a profile to a person, if the signed-in person may give it.",
    fr: "Donne un profil à une personne, si la personne connectée peut le donner.",
  },
  category: "auth",
  icon: "badge-plus",
  input: z.object({ user: z.string(), profile: z.string() }),
  output: z.object({ done: z.boolean() }),
  run: async ({ user, profile }, context) =>
    changeAs(profilesOf(context), drizzleStore(dbOf(context)), rolesOf(context), {
      action: "give",
      user,
      profile,
      caller: context.caller,
    }),
});
