import { type Database } from "../../shared/database.pg.js";
import { type DeviceAuthorization, type DeviceDecision, type DeviceStatus } from "../domain/device-authorization.js";
import { type DeviceStore } from "../domain/device-store.port.js";

interface Row {
  device_code_hash: string;
  user_code: string;
  machine_name: string;
  status: string;
  person_id: string | null;
  interval_seconds: number;
  created_at: Date;
  expires_at: Date;
  last_polled_at: Date | null;
}

function toAuthorization(row: Row): DeviceAuthorization {
  return {
    deviceCodeHash: row.device_code_hash,
    approvalCode: row.user_code,
    machineName: row.machine_name,
    // The table's CHECK constraint allows only these.
    status: row.status as DeviceStatus,
    personId: row.person_id,
    intervalSeconds: row.interval_seconds,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    lastPolledAt: row.last_polled_at,
  };
}

export class PgDeviceStore implements DeviceStore {
  constructor(private readonly db: Database) {}

  async create(authorization: DeviceAuthorization): Promise<void> {
    await this.db
      .insertInto("device_authorizations")
      .values({
        device_code_hash: authorization.deviceCodeHash,
        user_code: authorization.approvalCode,
        machine_name: authorization.machineName,
        status: authorization.status,
        person_id: authorization.personId,
        interval_seconds: authorization.intervalSeconds,
        created_at: authorization.createdAt,
        expires_at: authorization.expiresAt,
        last_polled_at: authorization.lastPolledAt,
      })
      .execute();
  }

  async findByDeviceCodeHash(deviceCodeHash: string): Promise<DeviceAuthorization | undefined> {
    const row = await this.db
      .selectFrom("device_authorizations")
      .selectAll()
      .where("device_code_hash", "=", deviceCodeHash)
      .executeTakeFirst();
    return row === undefined ? undefined : toAuthorization(row);
  }

  async findByApprovalCode(approvalCode: string): Promise<DeviceAuthorization | undefined> {
    const row = await this.db
      .selectFrom("device_authorizations")
      .selectAll()
      .where("user_code", "=", approvalCode)
      .executeTakeFirst();
    return row === undefined ? undefined : toAuthorization(row);
  }

  async recordPoll(poll: { authorization: DeviceAuthorization; at: Date; intervalSeconds: number }): Promise<boolean> {
    const { authorization, at, intervalSeconds } = poll;
    const previous = authorization.lastPolledAt;
    const result = await this.db
      .updateTable("device_authorizations")
      .set({ last_polled_at: at, interval_seconds: intervalSeconds })
      .where("device_code_hash", "=", authorization.deviceCodeHash)
      .where((row) => (previous === null ? row("last_polled_at", "is", null) : row("last_polled_at", "=", previous)))
      .executeTakeFirst();
    return result.numUpdatedRows > 0n;
  }

  async decide(choice: {
    approvalCode: string;
    decision: DeviceDecision;
    personId: string;
    now: Date;
  }): Promise<boolean> {
    const { approvalCode, decision, personId, now } = choice;
    const result = await this.db
      .updateTable("device_authorizations")
      .set({ status: decision, person_id: personId, decided_at: now })
      .where("user_code", "=", approvalCode)
      .where("status", "=", "pending")
      // The expiry rule is checked here too, so a decision and the deadline can't race.
      .where("expires_at", ">=", now)
      .executeTakeFirst();
    return result.numUpdatedRows > 0n;
  }

  async redeem(redemption: { authorization: DeviceAuthorization; tokenHash: string; now: Date }): Promise<boolean> {
    const { authorization, tokenHash, now } = redemption;
    return this.db.transaction().execute(async (trx) => {
      const redeemed = await trx
        .updateTable("device_authorizations")
        .set({ status: "redeemed" })
        .where("device_code_hash", "=", authorization.deviceCodeHash)
        .where("status", "=", "approved")
        .returning(["person_id", "machine_name"])
        .executeTakeFirst();
      if (redeemed?.person_id == null) return false;
      await trx
        .insertInto("cli_tokens")
        .values({
          token_hash: tokenHash,
          person_id: redeemed.person_id,
          machine_name: redeemed.machine_name,
          created_at: now,
          last_used_at: now,
        })
        .execute();
      return true;
    });
  }
}
