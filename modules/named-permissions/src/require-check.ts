import { PermissionRefused } from "./errors";
import type { NamedPermissions } from "./service";

/** What a route asks: one permission, `any` of several, or `all` of them. */
export type Requirement = string | { any: readonly [string, ...string[]] } | { all: readonly [string, ...string[]] };

/** The row a limited permission is checked on: where the route says its id is. */
export interface RowId {
  param: string;
}

/**
 * What `@Requires` decides, apart from NestJS so that it can be tested alone: `undefined` lets the
 * request in, 401 means no caller, 403 refuses, 404 is a row out of reach (as `assertCan`: not confirmed to exist), and a string is a refusal with its own sentence.
 * It lets in only when the permission is held (over the row `id` when the grant is limited);
 * everything else (no service, no caller, an unknown name, a missing id) refuses, so that removing
 * the extension, or breaking its file, never opens a route.
 */
export async function refusalOf(
  service: Pick<NamedPermissions, "assertCan"> | undefined,
  requirement: Requirement,
  caller: { id: string } | undefined,
  id?: string,
): Promise<undefined | 401 | 403 | 404 | string> {
  const [mode, names] =
    typeof requirement === "string"
      ? (["any", [requirement]] as const)
      : "any" in requirement
        ? (["any", requirement.any] as const)
        : (["all", requirement.all] as const);
  if (names.length === 0) return 403;
  if (!caller) return 401;
  if (!service) return 403;
  let sentence: string | undefined;
  let outOfReach = false;
  for (const name of names) {
    try {
      await service.assertCan(name, caller, { id });
      if (mode === "any") return undefined;
    } catch (error) {
      if (!(error instanceof PermissionRefused)) {
        // A failure to read the rules is not an answer: it stays an error (500), nothing is let in.
        throw error;
      }
      if (error.status === 404) {
        if (mode === "all") return 404;
        outOfReach = true;
      }
      sentence ??= error.message;
      if (mode === "all") return sentence;
    }
  }
  if (mode === "all") return undefined;
  // One of the permissions is held for some rows, this row is not among them: 404, as `assertCan`.
  return outOfReach ? 404 : (sentence ?? 403);
}
