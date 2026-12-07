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

/** A CLI waiting for approval (`GET /v1/auth/device?code=`): its approval code and the machine it runs on. */
export interface DeviceRequest {
  user_code: string;
  machine_name: string;
}

/** The pending device login this approval code names; an expired or used code throws CHUB_E_DEVICE_CODE_EXPIRED. */
export async function fetchDeviceRequest(approvalCode: string): Promise<DeviceRequest> {
  const response = await callApi(`/v1/auth/device?code=${encodeURIComponent(approvalCode)}`);
  return (await response.json()) as DeviceRequest;
}

/** Approves or denies the CLI waiting with this approval code. */
export async function decideDevice(approvalCode: string, decision: "approve" | "deny"): Promise<void> {
  await callApi(`/v1/auth/device/${decision}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ user_code: approvalCode }),
  });
}
