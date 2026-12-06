-- Every GitHub webhook delivery chub processed (M0-08a), by its X-GitHub-Delivery id, so a redelivery of the same id
-- is answered as a duplicate and not processed twice. A delivery that failed isn't here, so GitHub's retry runs again.
CREATE TABLE webhook_deliveries (
  delivery_id text PRIMARY KEY,
  event text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);
