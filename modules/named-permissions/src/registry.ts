import type { NamedPermissions } from "./service";

/**
 * The functions the module of the hook made at start, for the blocks of the same process: a node
 * is given the services by name only, and the role of a person comes from the service of the
 * application's users, which only the Nest module can reach.
 */
let shared: NamedPermissions | undefined;

export const shareNamedPermissions = (service: NamedPermissions) => {
  shared = service;
};
export const sharedNamedPermissions = () => shared;
