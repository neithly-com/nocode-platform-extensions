/**
 * The rows of what `db.execute` gives: an array with Drizzle 1.0 over node-postgres, `{ rows }` with
 * other drivers. Both are read, so that a change of driver does not close the application.
 */
export function rowsOf<Row>(result: unknown): Row[] {
  return (Array.isArray(result) ? result : (result as { rows: Row[] }).rows) as Row[];
}
