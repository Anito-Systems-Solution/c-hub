import { type GithubProfile, type Person } from "./person.js";

export interface PersonStore {
  /** Adds the person, or refreshes their login, name and avatar when their GitHub user id is known. */
  upsert(profile: GithubProfile): Promise<Person>;
  findById(id: string): Promise<Person | undefined>;
}
