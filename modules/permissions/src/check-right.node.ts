import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { permissionsOf } from "./for-context";

// For a workflow that must stop, or take another branch, when the person has no right (ADR 0092).
export default defineNode({
  name: { en: "Check a right", fr: "Vérifier un droit" },
  description: {
    en: "Says whether a person may read, create, update or delete in a table. The signed-in person when none is given.",
    fr: "Dit si une personne peut lire, créer, modifier ou supprimer dans une table. La personne connectée si aucune n'est donnée.",
  },
  category: "permissions",
  icon: "shield-check",
  input: z.object({
    userId: z.string().optional(),
    table: z.string(),
    action: z.enum(["read", "create", "update", "delete"]),
  }),
  fields: {
    userId: { label: { en: "Person (the signed-in one by default)", fr: "Personne (la connectée par défaut)" } },
    table: { label: { en: "Table", fr: "Table" } },
    action: { label: { en: "Action", fr: "Action" } },
  },
  output: z.object({ allowed: z.boolean(), reason: z.string().optional() }),
  run: async ({ userId, table, action }, context) => {
    const who = userId ?? context.caller?.id;
    // Nobody to ask about: closed, never "allowed".
    if (who === undefined) return { allowed: false, reason: "No person is signed in" };
    const access = await permissionsOf(context).access(who, table, action);
    return access.allowed ? { allowed: true } : { allowed: false, reason: access.reason };
  },
});
