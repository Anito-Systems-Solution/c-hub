import { type Database } from "../../shared/database.pg.js";
import { isDueForRenewal, isExpired, type SignInSession } from "../domain/session.js";
import { type SessionStore } from "../domain/session-store.port.js";

export class PgSessionStore implements SessionStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date,
  ) {}

  async create(session: { idHash: string; personId: string }): Promise<void> {
    const now = this.now();
    await this.db
      .insertInto("sign_in_sessions")
      .values({ id_hash: session.idHash, person_id: session.personId, created_at: now, last_seen_at: now })
      .execute();
  }

  async lookUp(idHash: string): Promise<SignInSession | undefined> {
    const row = await this.db
      .selectFrom("sign_in_sessions")
      .selectAll()
      .where("id_hash", "=", idHash)
      .executeTakeFirst();
    if (row === undefined) return undefined;
    const session = { idHash, personId: row.person_id, createdAt: row.created_at, lastSeenAt: row.last_seen_at };
    const now = this.now();
    if (isExpired(session, now)) {
      await this.delete(idHash);
      return undefined;
    }
    if (!isDueForRenewal(session, now)) return session;
    await this.db.updateTable("sign_in_sessions").set({ last_seen_at: now }).where("id_hash", "=", idHash).execute();
    return { ...session, lastSeenAt: now };
  }

  async delete(idHash: string): Promise<void> {
    await this.db.deleteFrom("sign_in_sessions").where("id_hash", "=", idHash).execute();
  }
}
