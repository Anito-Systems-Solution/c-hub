import { type Database } from "../../shared/database.pg.js";
import { type AccessCache, type CachedAccess } from "../domain/access-cache.port.js";
import { type AccessLevel } from "../domain/repo-permission.port.js";

/** The access cache in Postgres: one row per (Person, Project). */
export class PgAccessCache implements AccessCache {
  constructor(private readonly db: Database) {}

  async get(personId: string, projectId: string): Promise<CachedAccess | undefined> {
    const row = await this.db
      .selectFrom("repo_access_cache")
      .select(["level", "checked_at"])
      .where("person_id", "=", personId)
      .where("project_id", "=", projectId)
      .executeTakeFirst();
    // The column's CHECK constraint allows only AccessLevel values.
    return row === undefined ? undefined : { level: row.level as AccessLevel, checkedAt: row.checked_at };
  }

  async put(personId: string, projectId: string, access: CachedAccess): Promise<void> {
    await this.db
      .insertInto("repo_access_cache")
      .values({ person_id: personId, project_id: projectId, level: access.level, checked_at: access.checkedAt })
      .onConflict((conflict) =>
        conflict
          .columns(["person_id", "project_id"])
          .doUpdateSet({ level: access.level, checked_at: access.checkedAt }),
      )
      .execute();
  }
}
