import type { ProfilesFile } from "./profiles-file";

/** What the answers need of the database: a fake one tests the rules without any. */
export interface ProfilesStore {
  /** The ids of the profiles a person holds. */
  profileIdsOf(userId: string): Promise<string[]>;
  /** The ids of the people who hold a profile, by the id of the profile. */
  peopleOf(profileId: string): Promise<string[]>;
}

/** The profiles of a person, by name and sorted; one that left the file gives nothing and is not listed. */
export async function profilesOf(
  store: ProfilesStore,
  file: ProfilesFile,
  userId: string,
): Promise<string[]> {
  const held = await store.profileIdsOf(userId);
  return file.profiles
    .filter((profile) => held.includes(profile.id))
    .map((profile) => profile.name)
    .toSorted();
}

/** Whether a person holds a profile, by its name. A profile that does not exist is held by no one. */
export async function hasProfile(
  store: ProfilesStore,
  file: ProfilesFile,
  userId: string,
  name: string,
): Promise<boolean> {
  return (await profilesOf(store, file, userId)).includes(name);
}

/** The people who hold a profile, by its name; a profile that does not exist has none. */
export async function peopleOfProfile(
  store: ProfilesStore,
  file: ProfilesFile,
  name: string,
): Promise<string[]> {
  const profile = file.profiles.find((one) => one.name === name);
  return profile ? store.peopleOf(profile.id) : [];
}

/**
 * How many people lose a profile when it is deleted, for the confirmation. Deleting only takes the
 * profile and its rights away from them: it never gives anyone more.
 */
export async function removalImpact(
  store: ProfilesStore,
  file: ProfilesFile,
  name: string,
): Promise<number> {
  return (await peopleOfProfile(store, file, name)).length;
}
