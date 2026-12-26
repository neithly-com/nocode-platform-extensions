import { readFileSync } from "node:fs";

import shipped from "../data/named-permissions.json" with { type: "json" };
import { type NamedRules, parseRules } from "./rules";

/**
 * The rules, read at start. They are the file `data/named-permissions.json`, built into the
 * application so that a deploy is what changes them (a merge restarts it). A file that is not valid
 * throws: the application refuses to start, because rules nobody can read must never be read as "no
 * rules". `NAMED_PERMISSIONS_FILE` reads another file, for tests.
 */
export function loadRules(path = process.env.NAMED_PERMISSIONS_FILE): NamedRules {
  return parseRules(path === undefined ? JSON.stringify(shipped) : readFileSync(path, "utf8"));
}

let cached: NamedRules | undefined;
/** The rules of this process, read once: a node run at each workflow step does not read them again. */
export const rulesOnce = () => (cached ??= loadRules());
