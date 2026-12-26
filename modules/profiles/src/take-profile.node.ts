import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { dbOf, profilesOf, rolesOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { changeAs } from "./profiles-file";

// Changes who holds a profile: refused (403/404) by the rules of `changeProfile`, never silently.
export default defineNode({
  name: { en: "Take a profile away", fr: "Retirer un profil" },
  description: {
    en: "Takes a profile away from a person, if the signed-in person may do it.",
    fr: "Retire un profil à une personne, si la personne connectée peut le faire.",
  },
  category: "auth",
  icon: "badge-minus",
  input: z.object({ user: z.string(), profile: z.string() }),
  output: z.object({ done: z.boolean() }),
  run: async ({ user, profile }, context) =>
    changeAs(profilesOf(context), drizzleStore(dbOf(context)), rolesOf(context), {
      action: "take",
      user,
      profile,
      caller: context.caller,
    }),
});
