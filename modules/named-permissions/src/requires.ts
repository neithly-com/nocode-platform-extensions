import {
  applyDecorators,
  type ExecutionContext,
  type CallHandler,
  ForbiddenException,
  Inject,
  Injectable,
  type NestInterceptor,
  NotFoundException,
  Optional,
  SetMetadata,
  UnauthorizedException,
  UseInterceptors,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { PermissionRefused } from "./errors";
import { refusalOf, type Requirement } from "./require-check";
import type { NamedPermissions } from "./service";

/** Where the module of this extension provides the functions; absent, every `@Requires` refuses. */
export const NAMED_PERMISSIONS = Symbol.for("neithly.named-permissions");
const REQUIRED = "neithly:required-permissions";
const ID_PARAM = "neithly:required-permissions-id-param";

/**
 * Lets a signed-in person in if they hold the permission. One name in the simple form;
 * `{ any: [...] }` when one of several suffices, `{ all: [...] }` when every one is needed. Write it
 * with `@ForUser()`, which says who is calling, in either order: it is an interceptor, which Nest
 * runs after every guard of the route (decorators apply from the bottom up, so a guard written
 * first in the file would run last, and a guard of ours would have found no caller). Without a
 * caller the route answers 401.
 *
 * A permission limited to some rows (own, group) needs the row: say where its id is,
 * `@Requires("orders.cancel", { idParam: "id" })` reads `request.params.id`. Without it, a limited
 * grant refuses, and `check` reports the route. Closed by construction: no service, an unknown
 * permission, a missing id or an error all refuse.
 */
@Injectable()
export class RequiresInterceptor implements NestInterceptor {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Optional() @Inject(NAMED_PERMISSIONS) private readonly service?: NamedPermissions,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler) {
    const targets = [context.getHandler(), context.getClass()];
    const requirement = this.reflector.getAllAndOverride<Requirement | undefined>(REQUIRED, targets);
    if (!requirement) throw new ForbiddenException("This route needs a permission");
    const idParam = this.reflector.getAllAndOverride<string | undefined>(ID_PARAM, targets);
    const request = context.switchToHttp().getRequest<{
      currentUser?: { id: string };
      params?: Record<string, string | undefined>;
    }>();
    const id = idParam === undefined ? undefined : request.params?.[idParam];
    const refusal = await refusalOf(this.service, requirement, request.currentUser, id);
    if (refusal === undefined) return next.handle();
    if (refusal === 404) throw new NotFoundException("Not found");
    throw refusal === 401
      ? new UnauthorizedException("This route needs a signed-in user")
      : new ForbiddenException(refusal === 403 ? "This route needs a permission you do not have" : refusal);
  }
}

/** `@Requires("orders.cancel", { idParam: "id" })`, or `@Requires({ any: ["a.b", "c.d"] })`. */
export const Requires = (requirement: Requirement, options: { idParam?: string } = {}) =>
  applyDecorators(
    SetMetadata(REQUIRED, requirement),
    SetMetadata(ID_PARAM, options.idParam),
    UseInterceptors(RequiresInterceptor),
  );

/** An error of `assertCan` as the HTTP exception of its status, for a route that calls it. */
export function httpError(error: unknown): unknown {
  if (!(error instanceof PermissionRefused)) return error;
  return error.status === 404
    ? new NotFoundException(error.message)
    : new ForbiddenException(error.message);
}
