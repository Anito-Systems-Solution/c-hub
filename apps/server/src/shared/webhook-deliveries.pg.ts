import { type Database } from "./database.pg.js";

/** The GitHub webhook deliveries chub has processed, by `X-GitHub-Delivery` id (M0-08a). */
export class PgWebhookDeliveries {
  constructor(private readonly db: Database) {}

  async isProcessed(deliveryId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom("webhook_deliveries")
      .select("delivery_id")
      .where("delivery_id", "=", deliveryId)
      .executeTakeFirst();
    return row !== undefined;
  }

  /** Records a delivery once it was processed; recording it again is harmless. */
  async record(deliveryId: string, event: string): Promise<void> {
    await this.db
      .insertInto("webhook_deliveries")
      .values({ delivery_id: deliveryId, event })
      .onConflict((conflict) => conflict.column("delivery_id").doNothing())
      .execute();
  }
}
