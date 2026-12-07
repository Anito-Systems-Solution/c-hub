// The polling rules of the device flow (RFC 8628 §3.5): the interval, `slow_down` and expiry.
import { ChubError } from "@chub/core";

export interface DeviceGrant {
  token: string;
  login: string;
}

/** What one poll of the token endpoint said. */
export type PollAnswer =
  | { kind: "pending" }
  | { kind: "slow_down"; intervalSeconds?: number | undefined }
  | { kind: "approved"; grant: DeviceGrant }
  | { kind: "expired" }
  | { kind: "denied" };

/** RFC 8628 §3.5: `slow_down` adds 5 seconds to the interval. */
const SLOW_DOWN_STEP_SECONDS = 5;

export interface WaitOptions {
  poll: () => Promise<PollAnswer>;
  sleep: (milliseconds: number) => Promise<void>;
  now: () => number;
  intervalSeconds: number;
  expiresInSeconds: number;
}

/** Polls every interval until the Person approves; throws the server's expired or denied code at the end. */
export async function waitForApproval(options: WaitOptions): Promise<DeviceGrant> {
  const deadline = options.now() + options.expiresInSeconds * 1000;
  let interval = options.intervalSeconds;
  for (;;) {
    await options.sleep(interval * 1000);
    if (options.now() > deadline) throw new ChubError("CHUB_E_DEVICE_CODE_EXPIRED");
    const answer = await options.poll();
    switch (answer.kind) {
      case "approved":
        return answer.grant;
      case "denied":
        throw new ChubError("CHUB_E_DEVICE_CODE_DENIED");
      case "expired":
        throw new ChubError("CHUB_E_DEVICE_CODE_EXPIRED");
      case "slow_down":
        interval = Math.max(interval + SLOW_DOWN_STEP_SECONDS, answer.intervalSeconds ?? 0);
        break;
      case "pending":
        break;
    }
  }
}
