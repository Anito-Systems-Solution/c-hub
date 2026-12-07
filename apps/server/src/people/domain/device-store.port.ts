import { type DeviceAuthorization, type DeviceDecision } from "./device-authorization.js";

export interface DeviceStore {
  /** Stores a new pending authorization. */
  create(authorization: DeviceAuthorization): Promise<void>;
  findByDeviceCodeHash(deviceCodeHash: string): Promise<DeviceAuthorization | undefined>;
  findByApprovalCode(approvalCode: string): Promise<DeviceAuthorization | undefined>;
  /**
   * Records a poll at `at`, and the interval the client must keep from now on, if no other poll was recorded since
   * `authorization` was read; false when one was.
   */
  recordPoll(poll: { authorization: DeviceAuthorization; at: Date; intervalSeconds: number }): Promise<boolean>;
  /** Approves or denies a pending authorization that hasn't expired at `now`; false when it wasn't one. */
  decide(choice: { approvalCode: string; decision: DeviceDecision; personId: string; now: Date }): Promise<boolean>;
  /**
   * In one transaction: marks the approved authorization redeemed and stores its CLI token for the approving Person
   * and the machine. False, storing nothing, when it wasn't approved (another poll already redeemed it).
   */
  redeem(redemption: { authorization: DeviceAuthorization; tokenHash: string; now: Date }): Promise<boolean>;
}
