import { type DeviceAuthorization, type DeviceDecision } from "./device-authorization.js";

export interface DeviceStore {
  /** Stores a new pending authorization. */
  create(authorization: DeviceAuthorization): Promise<void>;
  findByDeviceCodeHash(deviceCodeHash: string): Promise<DeviceAuthorization | undefined>;
  findByApprovalCode(approvalCode: string): Promise<DeviceAuthorization | undefined>;
  /** Records a poll at `at`, and the interval the client must keep from now on. */
  recordPoll(deviceCodeHash: string, at: Date, intervalSeconds: number): Promise<void>;
  /** Approves or denies a pending authorization that hasn't expired at `now`; false when it wasn't one. */
  decide(choice: { approvalCode: string; decision: DeviceDecision; personId: string; now: Date }): Promise<boolean>;
  /** Marks an approved authorization redeemed; false when it wasn't approved (already redeemed by another poll). */
  redeem(deviceCodeHash: string): Promise<boolean>;
}
