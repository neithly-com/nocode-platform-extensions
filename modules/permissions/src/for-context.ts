import type { ExtensionContext } from "@repo/extension-sdk";

import { createPermissions } from "./permissions";
import { dbOf } from "./context";

/** The free functions bound to what a block was given: its database and the other extensions. */
export const permissionsOf = (context: ExtensionContext) =>
  createPermissions(dbOf(context), (extension) => context.use(extension));
