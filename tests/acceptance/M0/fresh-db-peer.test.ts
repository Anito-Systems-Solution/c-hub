import { expect, test } from "vitest";
import { useChub } from "../harness/index.js";
import { insertScratchRowAndCount } from "./fresh-db.js";

// The second file of M0-13/AC6 (harness.test.ts holds the scenario): its database has only its own row.
test("M0-13 support: a second file also sees only its own scratch row", async () => {
  const chub = await useChub();
  expect(insertScratchRowAndCount(chub)).toBe(1);
});
