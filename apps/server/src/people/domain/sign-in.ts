import { type CliTokenStore } from "./cli-token-store.port.js";
import { hashCliToken, isCliTokenShaped } from "./cli-token.js";
import { type Person } from "./person.js";
import { type GithubIdentity } from "./github-identity.port.js";
import { type PersonStore } from "./person-store.port.js";
import { hashSessionId, newSessionId } from "./session.js";
import { type SessionStore } from "./session-store.port.js";

export interface SignInDependencies {
  github: GithubIdentity;
  people: PersonStore;
  sessions: SessionStore;
}

/** Turns an authorised OAuth code into a Person (added or refreshed) and a new session; returns the cookie's id. */
export async function signIn(deps: SignInDependencies, code: string): Promise<{ person: Person; sessionId: string }> {
  const person = await deps.people.upsert(await deps.github.profileFor(code));
  const { id, idHash } = newSessionId();
  await deps.sessions.create({ idHash, personId: person.id });
  return { person, sessionId: id };
}

/** The Person a session cookie belongs to, or undefined when it's missing, unknown or expired. */
export async function signedInPerson(
  deps: Pick<SignInDependencies, "people" | "sessions">,
  sessionId: string | undefined,
): Promise<Person | undefined> {
  if (sessionId === undefined || sessionId === "") return undefined;
  const session = await deps.sessions.lookUp(hashSessionId(sessionId));
  return session === undefined ? undefined : deps.people.findById(session.personId);
}

/** The Person a CLI token belongs to, or undefined when it's malformed or unknown. */
export async function cliTokenPerson(
  deps: { people: PersonStore; tokens: CliTokenStore },
  token: string,
): Promise<Person | undefined> {
  if (!isCliTokenShaped(token)) return undefined;
  const found = await deps.tokens.lookUp(hashCliToken(token));
  return found === undefined ? undefined : deps.people.findById(found.personId);
}

/** Ends the session the cookie names, returning the Person it belonged to, if any. */
export async function signOut(
  deps: Pick<SignInDependencies, "people" | "sessions">,
  sessionId: string | undefined,
): Promise<Person | undefined> {
  const person = await signedInPerson(deps, sessionId);
  if (sessionId !== undefined) await deps.sessions.delete(hashSessionId(sessionId));
  return person;
}

const origin = "http://chub.invalid";

/** Where to go after signing in: a path on chub itself, else `/`, so the redirect can't send a person elsewhere. */
export function safeReturnTo(raw: string | undefined): string {
  if (raw === undefined || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  const url = new URL(raw, origin);
  return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : "/";
}
