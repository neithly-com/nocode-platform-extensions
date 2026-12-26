import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { dbOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { scopeData } from "./scope-data";

// Reads only: allowed in any workflow. Without a person, or with one who has no group: an empty list.
export default defineNode({
  name: { en: "Group of a person", fr: "Groupe d'une personne" },
  description: {
    en: "Gives the groups of a person, with no level above or below.",
    fr: "Donne les groupes d'une personne, sans niveau au-dessus ni en dessous.",
  },
  category: "auth",
  icon: "users",
  input: z.object({ userId: z.string().optional() }),
  output: z.object({ groupIds: z.array(z.string()) }),
  run: async ({ userId }, context) => ({
    groupIds: userId === undefined ? [] : await drizzleStore(dbOf(context), scopeData()).visibleGroups(userId, 0),
  }),
});
