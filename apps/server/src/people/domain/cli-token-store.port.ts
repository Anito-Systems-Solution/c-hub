export interface CliTokenStore {
  /** Stores a new token, created and last used now. */
  create(token: { tokenHash: string; personId: string; machineName: string }): Promise<void>;
  /** Whose token this hash is, or undefined; last-used is updated when it is a minute old or more. */
  lookUp(tokenHash: string): Promise<{ personId: string } | undefined>;
}
