import { type Access, accessSafely, type Scope, type Services } from "./access";
import { ACTIONS, ADMIN_ID, type Action, type Permissions } from "./permissions-file";

/** What the simulation of the tool asks (`api.simulation@1`): a role, some profiles, maybe a person. */
export interface SimulationInput {
  role: string;
  profiles: string[];
  person?: string | undefined;
}

type Answer = "yes" | "no" | "depends";

/**
 * How rows are counted, given by whoever has a database. A number, or `null` when the count was
 * stopped (`too-long`). It is asked only for the tables of the rules, never a name of the input.
 */
export interface RowCounter {
  total(table: string): Promise<number | null>;
  visible(table: string, scope: Scope): Promise<number | null>;
}

/** The part of an answer the console draws for a table (the closed schema of the tool cuts the rest). */
export interface SimulatedRow {
  table: string;
  count: "exact" | "too-long" | "depends";
  visible: number | null;
  total: number | null;
  actions: Record<Action, Answer>;
  from?: Partial<Record<Action, string>>;
  refused?: Action[];
}

const answerOf = (access: Access): Answer => (access.allowed ? "yes" : "no");

/**
 * What a role, some profiles and maybe one person could do on each protected table, with the same
 * `accessOf` the routes and the blocks use, so the screen never says what the rules do not do
 * (ADR 0092). It reads and writes nothing.
 *
 * With a person, the profiles and the scope that are really theirs are asked: the answer is exact.
 * Without one, only the role is known: an action the role does not decide and that profiles could
 * grant is `depends`, and so is any action once the rules are narrowed by Scope, since the rows
 * reached turn on the person. A role that is not in the file is an error, not an empty answer.
 * With a `counter`, `total` is the rows of the table and `visible` the rows the read reaches: exact
 * when the role, or the person, settles it, `depends` (with the total) when the rows reached turn on
 * who the person is, and `too-long` when a count was stopped. Without one, nothing is counted.
 */
export async function simulatePermissions(
  file: Permissions,
  services: Services,
  input: SimulationInput,
  counter?: RowCounter,
): Promise<{ rows: SimulatedRow[] }> {
  const entry = file.roles.find((role) => role.id === input.role);
  if (!entry) throw new Error(`The role ${input.role} is not in the rules`);
  const role = { id: entry.id, bypass: file.adminBypass && entry.id === ADMIN_ID };
  const person = input.person;
  const rows: SimulatedRow[] = [];
  for (const table of file.tables) {
    const actions = {} as Record<Action, Answer>;
    const from: Partial<Record<Action, string>> = {};
    const refused: Action[] = [];
    let reach: Scope | "depends" = "depends";
    for (const action of ACTIONS) {
      const verdict = file.rules[table]?.[role.id]?.[action];
      if (verdict === "denied") refused.push(action);
      if (person !== undefined) {
        const access = await accessSafely(file, role, services, person, table, action);
        actions[action] = answerOf(access);
        if (action === "read") reach = access.allowed ? access.scope : { kind: "none" };
        if (access.allowed && !access.bypass) {
          from[action] = access.grantedBy.by === "role" ? "role" : (access.grantedBy.profileIds[0] ?? "role");
        }
        continue;
      }
      // No person: the role alone, with the services that need one answered as "all rows".
      const open: Services = {
        scope: file.scoped ? { scopeOf: async () => ({ kind: "all" }) } : undefined,
      };
      const access = await accessSafely(file, role, open, "", table, action);
      const couldDepend =
        !role.bypass && file.tables.includes(table) && verdict === undefined && input.profiles.length > 0;
      const scoped = file.scoped && !role.bypass && file.tables.includes(table);
      if (access.allowed) {
        actions[action] = scoped ? "depends" : "yes";
      } else if (!couldDepend) {
        actions[action] = "no";
      } else {
        const asked = await profilesGrant(services, input.profiles, role.id, table, action);
        actions[action] = asked === undefined ? "depends" : asked.granted ? (scoped ? "depends" : "yes") : "no";
        if (asked?.granted) from[action] = asked.profileIds[0] ?? input.profiles[0] ?? "role";
      }
      if (access.allowed && !access.bypass) from[action] = "role";
      if (action === "read") reach = actions.read === "depends" ? "depends" : actions.read === "yes" ? (access.allowed ? access.scope : { kind: "all" }) : { kind: "none" };
    }
    const counted = counter ? await countRows(counter, table, reach) : undefined;
    rows.push({
      table,
      count: counted?.count ?? "depends",
      visible: counted?.visible ?? null,
      total: counted?.total ?? null,
      actions,
      ...(Object.keys(from).length > 0 ? { from } : {}),
      ...(refused.length > 0 ? { refused } : {}),
    });
  }
  return { rows };
}

/** The rows of a table and the rows a read reaches; `depends` keeps the total and says nothing of the rest. */
async function countRows(counter: RowCounter, table: string, reach: Scope | "depends") {
  const total = await counter.total(table);
  if (total === null) return { count: "too-long" as const, visible: null, total: null };
  if (reach === "depends") return { count: "depends" as const, visible: null, total };
  if (reach.kind === "all") return { count: "exact" as const, visible: total, total };
  if (reach.kind === "none") return { count: "exact" as const, visible: 0, total };
  const visible = await counter.visible(table, reach);
  return visible === null
    ? { count: "too-long" as const, visible: null, total }
    : { count: "exact" as const, visible, total };
}

/**
 * Which of the profiles chosen by hand grant an action the role leaves open. `undefined` when the
 * service cannot say (no Profiles, or one older than `grantFor`): the answer is then `depends`. A
 * service that fails closes the right, as the routes do.
 */
async function profilesGrant(services: Services, profileIds: string[], roleId: string, table: string, action: Action) {
  const ask = services.profiles?.grantFor;
  if (ask === undefined) return undefined;
  try {
    return await ask.call(services.profiles, { profileIds, roleId, table, action });
  } catch (error) {
    console.error(`Permissions: the profiles could not be asked for the simulation: ${String(error)}`);
    return { granted: false, profileIds: [] };
  }
}
