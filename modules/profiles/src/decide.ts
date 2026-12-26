/** What the role writes for a table and action: `allow`, `deny`, or nothing (`undefined`). */
export type RoleVerdict = "allow" | "deny" | undefined;

/**
 * Whether a person may do an action on a table (ADR 0092). The role wins: if it writes allow or
 * deny, that is the answer and the profiles are not read. Only when the role writes nothing do the
 * profiles decide. A profile can only grant (nothing in the mockups or the decisions lets one
 * refuse), so the grants of a person's profiles add up and taking a profile away can only close
 * access. Nothing written anywhere is a refusal.
 */
export function decide(role: RoleVerdict, profileGrants: readonly boolean[]): boolean {
  if (role !== undefined) return role === "allow";
  return profileGrants.includes(true);
}
