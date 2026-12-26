import { defineNode } from "@repo/extension-sdk";
import { z } from "zod";

import { namedPermissionsOf } from "./from-services";
import { sharedNamedPermissions } from "./registry";

// Reads only: allowed in any workflow. A workflow with no caller (event, schedule) passes no user,
// so the answer is no and it closes.
export default defineNode({
  name: { en: "Check a permission", fr: "Vérifier une permission" },
  description: {
    en: "Tells whether a person holds a named permission such as orders.cancel, and over that row. Can stop the run with a 403.",
    fr: "Dit si une personne a une permission nommée comme orders.cancel, et sur cette ligne. Peut arrêter l'exécution avec une 403.",
  },
  category: "auth",
  icon: "shield-check",
  input: z.object({
    user: z.string(),
    permission: z.string(),
    id: z.string().optional(),
    required: z.boolean().optional(),
    /** For a menu or a button: held over some rows, never to allow an action. */
    anyRow: z.boolean().optional(),
  }),
  output: z.object({ allowed: z.boolean() }),
  run: async ({ user, permission, id, required, anyRow }, context) => {
    const { can, canSome, assertCan } =
      sharedNamedPermissions() ?? namedPermissionsOf(context.services);
    if (anyRow) return { allowed: await canSome(permission, user) };
    if (required) {
      await assertCan(permission, user, { id });
      return { allowed: true };
    }
    return { allowed: await can(permission, user, { id }) };
  },
});
