import { defineHook } from "@repo/extension-sdk";
import { Global, Module } from "@nestjs/common";

import { loadRules } from "./context";
import { namedPermissionsOf } from "./from-services";
import { shareNamedPermissions } from "./registry";
import { NAMED_PERMISSIONS, RequiresInterceptor } from "./requires";

/** What the module of extensions lends by name, read when asked: use `services.db` at the call. */
const EXTENSION_SERVICES = Symbol.for("nocode.extension-services");
/** The users of the application: `roleRefOf` is undefined when no extension gives roles. */
const EXTENSION_USERS = Symbol.for("nocode.extension-users");
/** Where the app keeps what the extensions lend each other (`api.services@1`), by folder key. */
const LENT = Symbol.for("nocode.extension-lent");

interface Users {
  /** The real service of the extensions: its services carry what the extensions lend (LENT). */
  services?(): Record<string, unknown>;
  roleRefOf?(userId: string): Promise<{ id: string; bypass: boolean } | null | undefined>;
}

/**
 * Provides the functions to `@Requires`. The rules are read here, at start: a missing or invalid
 * file throws, so the application does not start rather than start open.
 */
@Global()
@Module({
  providers: [
    RequiresInterceptor,
    {
      provide: NAMED_PERMISSIONS,
      inject: [EXTENSION_SERVICES, { token: EXTENSION_USERS, optional: true }],
      useFactory: (services: Record<string, unknown>, users?: Users) => {
        const rules = loadRules();
        // The role of a person is the core's answer; none installed, or an error, is no role.
        // Profiles and Scope are read from what the extensions lend, at each call: one that is
        // not installed is absent (and closes what needs it), never read as open.
        // `services` is a lazy proxy that answers string names only, so the registry (a symbol) is
        // read from the users service, which builds the same object, and from the proxy as a fallback.
        const lent = () =>
          ((users?.services?.() ?? services) as { [LENT]?: Record<string, unknown> })[LENT] ?? {};
        const seen = new Proxy(services, {
          get: (target, name) =>
            name === "permissions"
              ? { roleRefOf: async (id: string) => (await users?.roleRefOf?.(id)) ?? null }
              : name === "profiles"
                ? lent()["neithly-com--profiles"]
                : name === "scope"
                  ? lent()["neithly-com--scope"]
                  : target[name as string],
        });
        const service = namedPermissionsOf(seen, () => rules);
        shareNamedPermissions(service);
        return service;
      },
    },
  ],
  exports: [NAMED_PERMISSIONS, RequiresInterceptor],
})
export class NamedPermissionsModule {}

export default defineHook({ at: "nestjs.imports@1", module: NamedPermissionsModule });
