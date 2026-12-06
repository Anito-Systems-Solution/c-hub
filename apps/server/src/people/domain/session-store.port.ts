import { type SignInSession } from "./session.js";

export interface SessionStore {
  /** Stores a new session, created and last seen now. */
  create(session: { idHash: string; personId: string }): Promise<void>;
  /** The live session with this hash: an expired one is deleted and absent, a stale one is renewed. */
  lookUp(idHash: string): Promise<SignInSession | undefined>;
  delete(idHash: string): Promise<void>;
}
