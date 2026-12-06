import { type GithubProfile } from "./person.js";

/**
 * The GitHub side of signing in. Throws CHUB_E_GITHUB_UNAVAILABLE, with GitHub's error name in
 * `details.github_error`, when GitHub refuses the code, fails or times out.
 */
export interface GithubIdentity {
  /** Exchanges the OAuth code for a user token and reads the profile with it; the token is never kept. */
  profileFor(code: string): Promise<GithubProfile>;
}
