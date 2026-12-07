import { expect, test } from "vitest";
import { DeviceLogin } from "../../src/people/domain/device-authorization.js";
import { hashCliToken } from "../../src/people/domain/cli-token.js";
import { PgCliTokenStore } from "../../src/people/infra/cli-token-store.pg.js";
import { PgDeviceStore } from "../../src/people/infra/device-store.pg.js";
import { PgPersonStore } from "../../src/people/infra/person-store.pg.js";
import { useFreshDatabase } from "../fixtures/database.js";

const database = useFreshDatabase();
const second = 1000;
const minute = 60 * second;
const start = new Date("2026-12-07T09:00:00Z");

/** A device login whose clock reads `clock.now`, so a test moves time by assigning it. */
function loginAt(clock: { now: Date }): DeviceLogin {
  const { db } = database();
  return new DeviceLogin({
    devices: new PgDeviceStore(db),
    now: () => clock.now,
  });
}

async function personId(githubUserId: number): Promise<string> {
  const people = new PgPersonStore(database().db);
  return (await people.upsert({ githubUserId, login: `octo-${String(githubUserId)}`, name: null, avatarUrl: "" })).id;
}

const later = (ms: number) => new Date(start.getTime() + ms);

test("M0-09a/AC3 a device code issued 15 minutes and 1 second ago answers expired_token", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const issued = await login.issue("laptop");
  clock.now = later(15 * minute + second);
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "expired" });
});

test("a device code polled at 14 minutes 59 seconds is still pending", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const issued = await login.issue("laptop");
  clock.now = later(15 * minute - second);
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "pending" });
});

test("M0-09a/AC4 polling twice within 5 seconds slows the client down to 10 seconds", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const issued = await login.issue("laptop");
  expect(issued.intervalSeconds).toBe(5);
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "pending" });
  clock.now = later(4 * second);
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "slow_down", intervalSeconds: 10 });
});

test("a slowed-down client keeps the longer interval", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const issued = await login.issue("laptop");
  await login.poll(issued.deviceCode);
  clock.now = later(4 * second);
  await login.poll(issued.deviceCode);
  // 6 seconds after the last poll is too fast for the 10-second interval; 15 seconds after it is fine.
  clock.now = later(10 * second);
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "slow_down", intervalSeconds: 15 });
  clock.now = later(25 * second);
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "pending" });
});

test("an unknown device code answers expired_token", async () => {
  const login = loginAt({ now: start });
  await expect(login.poll("not-a-device-code")).resolves.toEqual({ kind: "expired" });
});

test("an approved device code gets a CLI token once, which names the Person", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const owner = await personId(1);
  const issued = await login.issue("laptop");
  await expect(login.pending(issued.approvalCode.toLowerCase())).resolves.toMatchObject({ machineName: "laptop" });
  await expect(login.decide(issued.approvalCode, "approved", owner)).resolves.toBe(true);
  clock.now = later(5 * second);
  const granted = await login.poll(issued.deviceCode);
  expect(granted).toMatchObject({ kind: "approved", personId: owner });
  const token = granted.kind === "approved" ? granted.cliToken : "";
  expect(token).toMatch(/^chub_cli_[\w-]{43}$/);
  await expect(new PgCliTokenStore(database().db, () => clock.now).lookUp(hashCliToken(token))).resolves.toEqual({
    personId: owner,
  });
  clock.now = later(10 * second);
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "expired" });
});

test("a denied device code answers access_denied, and can't be approved afterwards", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const owner = await personId(2);
  const issued = await login.issue("desktop");
  await expect(login.decide(issued.approvalCode, "denied", owner)).resolves.toBe(true);
  await expect(login.decide(issued.approvalCode, "approved", owner)).resolves.toBe(false);
  await expect(login.pending(issued.approvalCode)).resolves.toBeUndefined();
  await expect(login.poll(issued.deviceCode)).resolves.toEqual({ kind: "denied" });
});

test("an expired user code can't be approved", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const owner = await personId(3);
  const issued = await login.issue("server");
  clock.now = later(15 * minute + second);
  await expect(login.pending(issued.approvalCode)).resolves.toBeUndefined();
  await expect(login.decide(issued.approvalCode, "approved", owner)).resolves.toBe(false);
});

test("last used is written at most once a minute", async () => {
  const clock = { now: start };
  const { db } = database();
  const store = new PgCliTokenStore(db, () => clock.now);
  const owner = await personId(4);
  await store.create({ tokenHash: "t1", personId: owner, machineName: "laptop" });
  const lastUsed = async () =>
    (await db.selectFrom("cli_tokens").select("last_used_at").where("token_hash", "=", "t1").executeTakeFirst())
      ?.last_used_at;
  clock.now = later(30 * second);
  await store.lookUp("t1");
  expect(await lastUsed()).toEqual(start);
  clock.now = later(61 * second);
  await store.lookUp("t1");
  expect(await lastUsed()).toEqual(later(61 * second));
  await expect(store.lookUp("unknown")).resolves.toBeUndefined();
});

test("of two polls at the same moment, one is slowed down", async () => {
  const clock = { now: start };
  const login = loginAt(clock);
  const issued = await login.issue("laptop");
  const outcomes = await Promise.all([login.poll(issued.deviceCode), login.poll(issued.deviceCode)]);
  expect(outcomes).toEqual(expect.arrayContaining([{ kind: "pending" }, { kind: "slow_down", intervalSeconds: 10 }]));
});
