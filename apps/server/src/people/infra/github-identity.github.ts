import { ChubError } from "@chub/core";
import { request } from "@octokit/request";
import { type GithubIdentity } from "../domain/github-identity.port.js";
import { type GithubProfile } from "../domain/person.js";

const timeoutMs = 10_000;

export interface GithubOAuthClient {
  clientId: string;
  clientSecret: string;
  /** github.com, or the replay proxy's web root. */
  webUrl: string;
  /** api.github.com, or the replay proxy. */
  apiUrl: string;
}

interface TokenAnswer {
  access_token?: string;
  error?: string;
}

interface UserAnswer {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
}

function unavailable(githubError: string, cause?: unknown): ChubError {
  return new ChubError("CHUB_E_GITHUB_UNAVAILABLE", { details: { github_error: githubError }, cause });
}

/** GitHub's name for what went wrong: its OAuth error, the HTTP status, or the kind of network failure. */
function githubErrorOf(err: unknown): string {
  if (err instanceof Error && "status" in err && typeof err.status === "number") return `http_${String(err.status)}`;
  if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) return "timeout";
  return "network_error";
}

/** The GitHub App's user OAuth web flow with Octokit's `request`: one code exchange, then `GET /user`. */
export class GithubAppIdentity implements GithubIdentity {
  constructor(private readonly client: GithubOAuthClient) {}

  async profileFor(code: string): Promise<GithubProfile> {
    try {
      const user = await this.userFor(await this.exchange(code));
      return { githubUserId: user.id, login: user.login, name: user.name, avatarUrl: user.avatar_url };
    } catch (err) {
      if (err instanceof ChubError) throw err;
      throw unavailable(githubErrorOf(err), err);
    }
  }

  private async exchange(code: string): Promise<string> {
    const response = await request("POST /login/oauth/access_token", {
      baseUrl: this.client.webUrl,
      headers: { accept: "application/json" },
      client_id: this.client.clientId,
      client_secret: this.client.clientSecret,
      code,
      request: { signal: AbortSignal.timeout(timeoutMs) },
    });
    const answer = response.data as TokenAnswer;
    // GitHub answers a refused code with 200 and an `error` field, such as bad_verification_code.
    if (answer.access_token === undefined) throw unavailable(answer.error ?? "no_access_token");
    return answer.access_token;
  }

  private async userFor(token: string): Promise<UserAnswer> {
    const response = await request("GET /user", {
      baseUrl: this.client.apiUrl,
      headers: { authorization: `Bearer ${token}` },
      request: { signal: AbortSignal.timeout(timeoutMs) },
    });
    return response.data as UserAnswer;
  }
}
