// The people feature's calls (M0-07a routes): who is signed in, signing in and signing out.
import { callApi } from "../shared/api";

/** `GET /v1/me`'s body: the signed-in Person. */
export interface SignedInPerson {
  github_user_id: number;
  login: string;
  name: string | null;
  avatar_url: string;
}

/** The signed-in Person, or undefined when no one is signed in (401). */
export async function fetchSignedInPerson(): Promise<SignedInPerson | undefined> {
  const response = await callApi("/v1/me", {}, [401]);
  if (response.status === 401) return undefined;
  return (await response.json()) as SignedInPerson;
}

/** Ends the session; the page reloads afterwards to show the signed-out shell. */
export async function signOut(): Promise<void> {
  await callApi("/auth/logout", { method: "POST" });
}

/** Where "Sign in with GitHub" goes: chub's GitHub sign-in, then back to `returnTo` (the current path). */
export function signInHref(returnTo: string): string {
  return `/auth/github/login?return_to=${encodeURIComponent(returnTo)}`;
}
