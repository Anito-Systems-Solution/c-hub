import { type ReactNode, useCallback, useEffect, useState } from "react";
import { fetchSignedInPerson, type SignedInPerson, signInHref, signOut } from "../people/api";
import { SignedInPersonView } from "../people/signed-in-person.view";
import { type FailureReport, describeFailure } from "./api";
import { ErrorBanner } from "./error-banner.view";

type SignInState = { kind: "loading" } | { kind: "signed-out" } | { kind: "signed-in"; person: SignedInPerson };

function currentPath(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/** The failure the error banner shows, and `fail` to report one from any call. */
function useFailure(): { failure: FailureReport | undefined; fail: (err: unknown) => void } {
  const [failure, setFailure] = useState<FailureReport | undefined>();
  const fail = useCallback((err: unknown) => {
    setFailure(describeFailure(err));
  }, []);
  return { failure, fail };
}

/** Who is signed in, learned once from `GET /v1/me`; a failed call goes to `fail`. */
function useSignInState(fail: (err: unknown) => void): SignInState {
  const [state, setState] = useState<SignInState>({ kind: "loading" });
  useEffect(() => {
    fetchSignedInPerson().then((person) => {
      setState(person === undefined ? { kind: "signed-out" } : { kind: "signed-in", person });
    }, fail);
  }, [fail]);
  return state;
}

/** Every page sits in the shell: the header with chub's name and who is signed in, any error, then the page. */
export function Shell({ children }: { children: ReactNode }) {
  const { failure, fail } = useFailure();
  const who = useSignInState(fail);
  const onSignOut = () => {
    signOut().then(() => {
      window.location.reload();
    }, fail);
  };
  return (
    <>
      <header>
        <span className="name">chub</span>
        <a href="/workspaces">Workspaces</a>
        {who.kind === "signed-out" && <a href={signInHref(currentPath())}>Sign in with GitHub</a>}
        {who.kind === "signed-in" && <SignedInPersonView person={who.person} onSignOut={onSignOut} />}
      </header>
      {failure !== undefined && <ErrorBanner error={failure} />}
      <main>{children}</main>
    </>
  );
}
