import { type Database } from "../../shared/database.pg.js";
import { isDueForTouch } from "../domain/cli-token.js";
import { type CliTokenStore } from "../domain/cli-token-store.port.js";

export class PgCliTokenStore implements CliTokenStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date,
  ) {}

  async create(token: { tokenHash: string; personId: string; machineName: string }): Promise<void> {
    const now = this.now();
    await this.db
      .insertInto("cli_tokens")
      .values({
        token_hash: token.tokenHash,
        person_id: token.personId,
        machine_name: token.machineName,
        created_at: now,
        last_used_at: now,
      })
      .execute();
  }

  async lookUp(tokenHash: string): Promise<{ personId: string } | undefined> {
    const row = await this.db
      .selectFrom("cli_tokens")
      .select(["person_id", "last_used_at"])
      .where("token_hash", "=", tokenHash)
      .executeTakeFirst();
    if (row === undefined) return undefined;
    const now = this.now();
    if (isDueForTouch(row.last_used_at, now))
      await this.db.updateTable("cli_tokens").set({ last_used_at: now }).where("token_hash", "=", tokenHash).execute();
    return { personId: row.person_id };
  }
}
