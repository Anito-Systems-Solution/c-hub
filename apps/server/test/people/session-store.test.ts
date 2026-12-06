import { expect, test } from "vitest";
import { PgPersonStore } from "../../src/people/infra/person-store.pg.js";
import { PgSessionStore } from "../../src/people/infra/session-store.pg.js";
import { useFreshDatabase } from "../fixtures/database.js";

const database = useFreshDatabase();
const minute = 60_000;
const day = 24 * 60 * minute;
const now = new Date("2026-12-06T12:00:00Z");

async function personId(githubUserId: number): Promise<string> {
  const people = new PgPersonStore(database().db);
  const person = await people.upsert({
    githubUserId,
    login: `octo-${String(githubUserId)}`,
    name: null,
    avatarUrl: "",
  });
  return person.id;
}

function storeAt(at: Date): PgSessionStore {
  return new PgSessionStore(database().db, () => at);
}

async function sessionSeen(idHash: string, ago: number): Promise<void> {
  const seenAt = new Date(now.getTime() - ago);
  await storeAt(seenAt).create({ idHash, personId: await personId(Number.parseInt(idHash, 16)) });
}

test("M0-07a/AC6 a session silent for 30 days and 1 minute is treated as absent and deleted", async () => {
  await sessionSeen("a1", 30 * day + minute);
  const store = storeAt(now);
  await expect(store.lookUp("a1")).resolves.toBeUndefined();
  await expect(storeAt(new Date(now.getTime() - 31 * day)).lookUp("a1")).resolves.toBeUndefined();
});

test("M0-07a/AC6 a session seen 29 days ago is found and renewed", async () => {
  await sessionSeen("b2", 29 * day);
  const found = await storeAt(now).lookUp("b2");
  expect(found).toMatchObject({ idHash: "b2", lastSeenAt: now });
  // Renewed: 29 more days later it is still live.
  await expect(storeAt(new Date(now.getTime() + 29 * day)).lookUp("b2")).resolves.toBeDefined();
});

test("a session seen within the hour is found without being renewed", async () => {
  const seenAt = new Date(now.getTime() - 30 * minute);
  await sessionSeen("c3", 30 * minute);
  await expect(storeAt(now).lookUp("c3")).resolves.toMatchObject({ lastSeenAt: seenAt });
});

test("a deleted session is absent", async () => {
  await sessionSeen("d4", 0);
  const store = storeAt(now);
  await store.delete("d4");
  await expect(store.lookUp("d4")).resolves.toBeUndefined();
});

test("signing in again updates the person's profile instead of adding one", async () => {
  const people = new PgPersonStore(database().db);
  const first = await people.upsert({ githubUserId: 77, login: "old", name: null, avatarUrl: "a" });
  const second = await people.upsert({ githubUserId: 77, login: "new", name: "New", avatarUrl: "b" });
  expect(second).toEqual({ ...first, login: "new", name: "New", avatarUrl: "b" });
  await expect(people.findById(first.id)).resolves.toEqual(second);
});
