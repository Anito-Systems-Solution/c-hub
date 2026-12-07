// The one registry of CHUB_E_* codes (verification.md §4). Each later Ticket adds its own codes here.
export interface ErrorEntry {
  readonly httpStatus: number;
  readonly message: string;
  readonly hint: string;
}

export const errorRegistry = {
  CHUB_E_INTERNAL: {
    httpStatus: 500,
    message: "Something went wrong inside chub.",
    hint: "Try again. If it keeps happening, report it with the correlation id.",
  },
  CHUB_E_VALIDATION: {
    httpStatus: 400,
    message: "The request isn't valid.",
    hint: "Fix the request as the message says, then send it again.",
  },
  CHUB_E_NOT_FOUND: {
    httpStatus: 404,
    message: "There's nothing at this address.",
    hint: "Check the method and path of the request.",
  },
  CHUB_E_CONFIG_INVALID: {
    httpStatus: 500,
    message: "The server's configuration isn't valid.",
    hint: "Fix the variables named in details.variables (see README.md §Commands), then start the server again.",
  },
  CHUB_E_DB_UNAVAILABLE: {
    httpStatus: 503,
    message: "chub can't reach its database.",
    hint: "Check that Postgres is running and that DATABASE_URL points at it, then try again.",
  },
  CHUB_E_UNAUTHENTICATED: {
    httpStatus: 401,
    message: "You aren't signed in, or your session has ended.",
    hint: "Sign in with GitHub, then try again.",
  },
  CHUB_E_OAUTH_STATE: {
    httpStatus: 400,
    message: "This sign-in link doesn't match the one chub started, or it has expired.",
    hint: "Start signing in again from chub.",
  },
  CHUB_E_GITHUB_UNAVAILABLE: {
    httpStatus: 502,
    message: "GitHub didn't complete the sign-in.",
    hint: "Try signing in again. If it keeps failing, check githubstatus.com.",
  },
  CHUB_E_WEBHOOK_SIGNATURE: {
    httpStatus: 401,
    message: "The webhook's X-Hub-Signature-256 is missing or wasn't made with chub's webhook secret.",
    hint: "Set the GitHub App's webhook secret to the server's CHUB_GITHUB_WEBHOOK_SECRET, then redeliver.",
  },
  CHUB_E_DEVICE_CODE_EXPIRED: {
    httpStatus: 400,
    message: "This login code has expired or was already used.",
    hint: "Run `chub login` again and approve the new code within 15 minutes.",
  },
  CHUB_E_DEVICE_CODE_DENIED: {
    httpStatus: 400,
    message: "This login was denied in the browser.",
    hint: "Run `chub login` again and click Approve if it's your machine.",
  },
  CHUB_E_PROJECT_NOT_FOUND: {
    httpStatus: 404,
    message: "chub has no Project for this repo that you can read.",
    hint: "Install the chub GitHub App on the repo's account or org and give it this repo, then try again.",
  },
  CHUB_E_NOT_LOGGED_IN: {
    httpStatus: 401,
    message: "You're not signed in.",
    hint: "Run `chub login --server <url>`, then try again.",
  },
  CHUB_E_SERVER_UNREACHABLE: {
    httpStatus: 503,
    message: "The chub server didn't answer.",
    hint: "Check the server URL and your network, then try again.",
  },
  CHUB_E_NO_GIT_REMOTE: {
    httpStatus: 400,
    message: "This folder has no git remote named origin.",
    hint: "Run `chub status` inside a clone whose `origin` remote points at GitHub.",
  },
  CHUB_E_GRAPH_REPO_NOT_FOUND: {
    httpStatus: 422,
    message: "The path given to the graph worker isn't a git repository with a commit.",
    hint: "Pass the root of a git working tree that has at least one commit.",
  },
  // 500: only the server calls the worker, so bad arguments are chub's own bug, not the client's.
  CHUB_E_GRAPH_USAGE: {
    httpStatus: 500,
    message: "The graph worker was called with arguments it doesn't accept.",
    hint: "Call it as `chub-graph extract <repo> --out <file>`; the message names the bad argument.",
  },
} as const satisfies Record<string, ErrorEntry>;

export type ChubErrorCode = keyof typeof errorRegistry;
