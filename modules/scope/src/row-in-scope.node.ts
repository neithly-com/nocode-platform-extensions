import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { dbOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { rowInDecisionByName } from "./in-scope";
import { decide } from "./resolve";
import { scopeData } from "./scope-data";

// Reads only: allowed in any workflow. No person, no rule, no row or a table that is not protected
// by Scope all give a plain answer (see the README): never an open door by default.
export default defineNode({
  name: { en: "Row in scope", fr: "Ligne dans la portée" },
  description: {
    en: "True if the row is in the scope of the person for the action, false otherwise or with no rule.",
    fr: "Vrai si la ligne est dans la portée de la personne pour l'action, faux sinon ou sans règle.",
  },
  category: "auth",
  icon: "table",
  input: z.object({
    userId: z.string().optional(),
    roleId: z.string().nullable().optional(),
    table: z.string(),
    action: z.enum(["read", "create", "update", "delete"]),
    id: z.string(),
  }),
  output: z.object({ inScope: z.boolean() }),
  run: async ({ userId, roleId, table, action, id }, context) => {
    if (userId === undefined) return { inScope: false };
    const db = dbOf(context);
    const decision = await decide(drizzleStore(db, scopeData()), {
      userId,
      roleId: roleId ?? null,
      table,
      action,
      // The bypass of the Admin is the core's: this block answers by the rules only, never wider.
      bypass: false,
    });
    return { inScope: await rowInDecisionByName(db, table, decision, id) };
  },
});
