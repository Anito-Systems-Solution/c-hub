import { sql } from "kysely";
import { type Database } from "../../shared/database.pg.js";
import { type GithubProfile, type Person } from "../domain/person.js";
import { type PersonStore } from "../domain/person-store.port.js";

const columns = ["id", "github_user_id", "login", "name", "avatar_url"] as const;

function toPerson(row: { id: string; github_user_id: string; login: string; name: string | null; avatar_url: string }) {
  return {
    id: row.id,
    githubUserId: Number(row.github_user_id),
    login: row.login,
    name: row.name,
    avatarUrl: row.avatar_url,
  } satisfies Person;
}

export class PgPersonStore implements PersonStore {
  constructor(private readonly db: Database) {}

  async upsert(profile: GithubProfile): Promise<Person> {
    const values = { login: profile.login, name: profile.name, avatar_url: profile.avatarUrl };
    const row = await this.db
      .insertInto("people")
      .values({ github_user_id: profile.githubUserId, ...values })
      .onConflict((conflict) => conflict.column("github_user_id").doUpdateSet({ ...values, updated_at: sql`now()` }))
      .returning(columns)
      .executeTakeFirstOrThrow();
    return toPerson(row);
  }

  async findById(id: string): Promise<Person | undefined> {
    const row = await this.db.selectFrom("people").select(columns).where("id", "=", id).executeTakeFirst();
    return row === undefined ? undefined : toPerson(row);
  }
}
