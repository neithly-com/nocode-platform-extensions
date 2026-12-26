import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { dbOf } from "./context";
import { drizzleStore } from "./drizzle-store";
import { permissionsData } from "./permissions-data";
import { giveRoleAs } from "./role-of";

// The person signed in gives the role, from the context of the run: never from the input, which
// any caller of the route could write (ADR 0092). Without a caller (an event, a schedule, a run
// that resumed) it refuses.
export default defineNode({
  name: { en: "Give a role", fr: "Donner un rôle" },
  description: {
    en: "Gives a person a role, or takes it away, if the signed-in person may: only a role placed below their own, never their own role, never the last Admin.",
    fr: "Donne un rôle à une personne, ou le retire, si la personne connectée le peut : seulement un rôle placé sous le sien, jamais le sien, jamais le dernier Admin.",
  },
  category: "permissions",
  icon: "user-cog",
  input: z.object({
    userId: z.string(),
    role: z.string().nullable().describe("The name of the role, or null for the default one"),
  }),
  fields: {
    userId: { label: { en: "Person", fr: "Personne" } },
    role: { label: { en: "Role", fr: "Rôle" } },
  },
  output: z.object({ done: z.literal(true) }),
  run: async ({ userId, role }, context) => {
    await giveRoleAs(
      permissionsData(),
      drizzleStore(dbOf(context)),
      context.caller ? { id: context.caller.id } : null,
      userId,
      role,
    );
    return { done: true as const };
  },
});
