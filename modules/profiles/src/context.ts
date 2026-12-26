import { readFileSync } from "node:fs";

import type { ExtensionContext } from "@repo/extension-sdk";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgAsyncDatabase } from "drizzle-orm/pg-core";

import shipped from "../data/profiles.json" with { type: "json" };
import { type ProfilesFile, type RoleReader, readProfiles } from "./profiles-file";

/** The database the application lends its extensions. */
export const dbOf = (context: ExtensionContext) =>
  context.services.db as PgAsyncDatabase<NodePgQueryResultHKT>;

let loaded: ProfilesFile | undefined;

/**
 * `data/profiles.json` of the package, built into the application as Named permissions does with its
 * file (a `new URL(..., import.meta.url)` read breaks once the application is bundled), so that a deploy
 * (a merge restarts the application) is what changes it, and read once. A missing or invalid file throws, so that the node or the service fails and
 * nothing is allowed. `PROFILES_FILE` names another path, for the tests.
 */
export function profilesOf(_context?: ExtensionContext): ProfilesFile {
  if (loaded) return loaded;
  const path = process.env.PROFILES_FILE;
  const read = readProfiles(path === undefined ? shipped : JSON.parse(readFileSync(path, "utf8")));
  if (!read.ok) throw new Error(`Profiles: ${path ?? "data/profiles.json"} is not valid: ${read.errors.join("; ")}`);
  loaded = read.file;
  return loaded;
}

export const rolesOf = (context: ExtensionContext): RoleReader => {
  const roles = context.use("neithly-com--permissions") as RoleReader | undefined;
  if (!roles) throw new Error("The Permissions extension is not installed");
  return roles;
};
