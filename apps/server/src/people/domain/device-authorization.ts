import { randomBytes } from "node:crypto";
import { newCliToken } from "./cli-token.js";
import { type DeviceStore } from "./device-store.port.js";
import { sha256Hex } from "./secret-hash.js";
import { newApprovalCode, parseApprovalCode } from "./user-code.js";

/** RFC 8628 §3.2: how long a device code lives, and how often the CLI may poll at first. */
export const deviceCodeLifetimeSeconds = 15 * 60;
const pollIntervalSeconds = 5;
/** RFC 8628 §3.5: each `slow_down` adds 5 seconds to the interval, for every later poll too. */
const slowDownStepSeconds = 5;

export type DeviceDecision = "approved" | "denied";
export type DeviceStatus = "pending" | DeviceDecision | "redeemed";

/**
 * One `chub login` in progress (RFC 8628's device authorization): the CLI holds the device code, the Person types or
 * confirms the approval code (RFC 8628's user code) in the browser and approves or denies it. Only the device code's SHA-256 hash is stored.
 */
export interface DeviceAuthorization {
  deviceCodeHash: string;
  /** 8 characters, stored without the dash (user-code.ts). */
  approvalCode: string;
  machineName: string;
  status: DeviceStatus;
  /** Who approved or denied it. */
  personId: string | null;
  intervalSeconds: number;
  createdAt: Date;
  expiresAt: Date;
  lastPolledAt: Date | null;
}

/** What a poll of `POST /v1/auth/device/token` answers (RFC 8628 §3.5). */
export type PollOutcome =
  | { kind: "pending" }
  | { kind: "slow_down"; intervalSeconds: number }
  | { kind: "expired" }
  | { kind: "denied" }
  | { kind: "approved"; personId: string; cliToken: string };

function isExpiredAt(authorization: DeviceAuthorization, now: Date): boolean {
  return now.getTime() > authorization.expiresAt.getTime();
}

/** A poll sooner than the interval after the last one is too fast. */
function isTooFast(authorization: DeviceAuthorization, now: Date): boolean {
  const last = authorization.lastPolledAt;
  return last !== null && now.getTime() - last.getTime() < authorization.intervalSeconds * 1000;
}

export interface DeviceLoginDependencies {
  devices: DeviceStore;
  now: () => Date;
}

/** The device login rules: issuing codes, the Person's decision, and polling until a CLI token is handed out once. */
export class DeviceLogin {
  constructor(private readonly deps: DeviceLoginDependencies) {}

  /** A new pending authorization for `machineName`; the device code is returned once and never stored. */
  async issue(machineName: string): Promise<{ deviceCode: string; approvalCode: string; intervalSeconds: number }> {
    const now = this.deps.now();
    const deviceCode = randomBytes(32).toString("base64url");
    const approvalCode = newApprovalCode();
    await this.deps.devices.create({
      deviceCodeHash: sha256Hex(deviceCode),
      approvalCode,
      machineName,
      status: "pending",
      personId: null,
      intervalSeconds: pollIntervalSeconds,
      createdAt: now,
      expiresAt: new Date(now.getTime() + deviceCodeLifetimeSeconds * 1000),
      lastPolledAt: null,
    });
    return { deviceCode, approvalCode, intervalSeconds: pollIntervalSeconds };
  }

  /** The pending, unexpired authorization a typed approval code names, for the `/device` page to confirm. */
  async pending(typedApprovalCode: string): Promise<DeviceAuthorization | undefined> {
    const approvalCode = parseApprovalCode(typedApprovalCode);
    if (approvalCode === undefined) return undefined;
    const authorization = await this.deps.devices.findByApprovalCode(approvalCode);
    if (authorization?.status !== "pending" || isExpiredAt(authorization, this.deps.now())) return undefined;
    return authorization;
  }

  /** The Person's Approve or Deny; false when the code isn't pending any more (decided, expired or unknown). */
  async decide(typedApprovalCode: string, decision: DeviceDecision, personId: string): Promise<boolean> {
    const approvalCode = parseApprovalCode(typedApprovalCode);
    if (approvalCode === undefined) return false;
    return this.deps.devices.decide({ approvalCode, decision, personId, now: this.deps.now() });
  }

  /** One poll. An unknown or already redeemed device code answers like an expired one: it can never give a token. */
  async poll(deviceCode: string): Promise<PollOutcome> {
    const now = this.deps.now();
    const deviceCodeHash = sha256Hex(deviceCode);
    const authorization = await this.deps.devices.findByDeviceCodeHash(deviceCodeHash);
    if (authorization === undefined || authorization.status === "redeemed" || isExpiredAt(authorization, now))
      return { kind: "expired" };
    if (authorization.status === "denied") return { kind: "denied" };
    if (authorization.status === "approved") return this.redeem(authorization);
    const slowDown = isTooFast(authorization, now);
    const intervalSeconds = authorization.intervalSeconds + (slowDown ? slowDownStepSeconds : 0);
    const recorded = await this.deps.devices.recordPoll({ authorization, at: now, intervalSeconds });
    // Another poll recorded itself in between: this one came too fast.
    if (!recorded) return { kind: "slow_down", intervalSeconds: authorization.intervalSeconds + slowDownStepSeconds };
    return slowDown ? { kind: "slow_down", intervalSeconds } : { kind: "pending" };
  }

  private async redeem(authorization: DeviceAuthorization): Promise<PollOutcome> {
    const personId = authorization.personId;
    if (personId === null) return { kind: "expired" };
    const { token, tokenHash } = newCliToken();
    const redeemed = await this.deps.devices.redeem({ authorization, tokenHash, now: this.deps.now() });
    return redeemed ? { kind: "approved", personId, cliToken: token } : { kind: "expired" };
  }
}
