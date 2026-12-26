import { readFileSync } from "node:fs";

import shipped from "../data/permissions.json" with { type: "json" };
import { type Permissions, readPermissions } from "./permissions-file";

let loaded: Permissions | undefined;

/**
 * `data/permissions.json` of the package, read once at start and after each deploy (a merge restarts
 * the application). The file goes into the application with the code (a static import), since a
 * path read at run time may not exist once the application is built. A file that is invalid throws:
 * the calls refuse, and nothing is ever opened by an error (ADR 0092). `PERMISSIONS_FILE` names
 * another path, for the tests.
 */
export function permissionsData(): Permissions {
  if (loaded) return loaded;
  const path = process.env.PERMISSIONS_FILE;
  const text = path === undefined ? JSON.stringify(shipped) : readFileSync(path, "utf8");
  const result = readPermissions(text);
  if ("problems" in result) {
    throw new Error(`Permissions: ${path ?? "data/permissions.json"} is not valid: ${result.problems.join("; ")}`);
  }
  loaded = result.permissions;
  return loaded;
}
