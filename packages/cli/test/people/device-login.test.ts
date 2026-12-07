import { expect, test } from "vitest";
import { type PollAnswer, waitForApproval } from "../../src/people/domain/device-login.js";

/** A clock the fake `sleep` advances, so the polling rules run without waiting. */
function run(answers: PollAnswer[], options: { interval?: number; expiresIn?: number } = {}) {
  let clock = 0;
  const sleeps: number[] = [];
  const queue = [...answers];
  const result = waitForApproval({
    poll: () => Promise.resolve(queue.shift() ?? { kind: "pending" }),
    sleep: (ms) => {
      sleeps.push(ms / 1000);
      clock += ms;
      return Promise.resolve();
    },
    now: () => clock,
    intervalSeconds: options.interval ?? 5,
    expiresInSeconds: options.expiresIn ?? 900,
  });
  return { result, sleeps };
}

const approved: PollAnswer = { kind: "approved", grant: { token: "chub_cli_x", login: "ana" } };

test("polls at the server's interval until the Person approves", async () => {
  const { result, sleeps } = run([{ kind: "pending" }, { kind: "pending" }, approved]);
  await expect(result).resolves.toEqual({ token: "chub_cli_x", login: "ana" });
  expect(sleeps).toEqual([5, 5, 5]);
});

test("slow_down adds five seconds, or takes the server's larger interval", async () => {
  const { result, sleeps } = run([{ kind: "slow_down" }, { kind: "slow_down", intervalSeconds: 30 }, approved]);
  await result;
  expect(sleeps).toEqual([5, 10, 30]);
});

test("a denied or expired code ends the login with the server's code", async () => {
  await expect(run([{ kind: "denied" }]).result).rejects.toMatchObject({ code: "CHUB_E_DEVICE_CODE_DENIED" });
  await expect(run([{ kind: "expired" }]).result).rejects.toMatchObject({ code: "CHUB_E_DEVICE_CODE_EXPIRED" });
});

test("gives up locally once the code's lifetime has passed", async () => {
  const { result } = run([], { interval: 5, expiresIn: 12 });
  await expect(result).rejects.toMatchObject({ code: "CHUB_E_DEVICE_CODE_EXPIRED" });
});
