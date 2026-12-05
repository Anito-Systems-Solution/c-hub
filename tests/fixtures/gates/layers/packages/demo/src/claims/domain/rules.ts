import { now } from "../../shared/clock.js";
import { store } from "../../sessions/infra/store.pg.js";

export const expiresAt = now() + store.ttl;
