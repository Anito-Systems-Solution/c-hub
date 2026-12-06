import { expect, test } from "vitest";
import { PgWebhookDeliveries } from "../../src/shared/webhook-deliveries.pg.js";
import { useFreshDatabase } from "../fixtures/database.js";

const database = useFreshDatabase();

test("a delivery is processed once: recorded after success, then known", async () => {
  const deliveries = new PgWebhookDeliveries(database().db);
  expect(await deliveries.isProcessed("d-1")).toBe(false);
  await deliveries.record("d-1", "installation");
  await deliveries.record("d-1", "installation");
  expect(await deliveries.isProcessed("d-1")).toBe(true);
});
