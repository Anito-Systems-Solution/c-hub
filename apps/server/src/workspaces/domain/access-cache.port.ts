import { type AccessLevel } from "./repo-permission.port.js";

export interface CachedAccess {
  level: AccessLevel;
  checkedAt: Date;
}

/** The last answer GitHub gave for a (Person, Project), kept in Postgres. */
export interface AccessCache {
  get(personId: string, projectId: string): Promise<CachedAccess | undefined>;
  /** Replaces any earlier answer for the pair. */
  put(personId: string, projectId: string, access: CachedAccess): Promise<void>;
}
