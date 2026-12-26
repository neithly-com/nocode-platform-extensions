/**
 * A table or a column named in the settings becomes part of a query, so it is checked at the
 * door and again where it is read: letters, digits and underscores, never a quote or a dot.
 */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

export const isIdentifier = (value: unknown): value is string =>
  typeof value === "string" && IDENTIFIER.test(value);

export function assertIdentifier(value: unknown, what: string): string {
  if (!isIdentifier(value)) throw new Error(`${what} is not a valid table or column name`);
  return value;
}
