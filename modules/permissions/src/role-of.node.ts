import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { permissionsOf } from "./for-context";

// The role by its name, for a workflow that branches on who is calling (ADR 0092).
export default defineNode({
  name: { en: "Get the role of a person", fr: "Lire le rôle d'une personne" },
  description: {
    en: "The name of the role of a person: the signed-in one when none is given. Empty when nobody is signed in.",
    fr: "Le nom du rôle d'une personne : la connectée si aucune n'est donnée. Vide si personne n'est connecté.",
  },
  category: "permissions",
  icon: "user",
  input: z.object({ userId: z.string().optional() }),
  fields: { userId: { label: { en: "Person (the signed-in one by default)", fr: "Personne (la connectée par défaut)" } } },
  output: z.object({ role: z.string().nullable() }),
  run: async ({ userId }, context) => {
    const who = userId ?? context.caller?.id;
    return { role: who === undefined ? null : await permissionsOf(context).roleOf(who) };
  },
});
