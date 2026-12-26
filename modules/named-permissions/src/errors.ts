/** A refusal with the HTTP status the route answers: 403 for no permission, 404 for a row out of reach. */
export class PermissionRefused extends Error {
  readonly status: 403 | 404;

  constructor(status: 403 | 404, message: string) {
    super(message);
    this.name = "PermissionRefused";
    this.status = status;
  }
}
