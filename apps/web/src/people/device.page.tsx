import { type FormEvent, useEffect, useState } from "react";
import { describeFailure, type FailureReport } from "../shared/api";
import { ErrorBanner } from "../shared/error-banner.view";
import { decideDevice, type DeviceRequest, fetchDeviceRequest, fetchSignedInPerson, signInHref } from "./api";

type Step =
  | { kind: "loading" }
  | { kind: "enter" }
  | { kind: "confirm"; request: DeviceRequest }
  | { kind: "done"; decision: "approve" | "deny" };

/** Kept across sign-in in this tab, so the code never travels in `return_to`, where request logs would show it. */
const storedCodeKey = "chub_device_code";

/** The code from `verification_uri_complete`, or the one kept while the Person signed in. */
function codeToConfirm(): string {
  return new URLSearchParams(window.location.search).get("code") ?? sessionStorage.getItem(storedCodeKey) ?? "";
}

/**
 * The device login page (`/device`, M0-09a): a signed-in Person enters or confirms the code `chub login` showed, sees
 * which machine asks, then approves or denies it. Signed-out visitors sign in first and come back here.
 */
export function DevicePage() {
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [code, setCode] = useState(codeToConfirm);
  const [failure, setFailure] = useState<FailureReport | undefined>();
  const fail = (err: unknown) => setFailure(describeFailure(err));
  const lookUp = (approvalCode: string) => {
    setFailure(undefined);
    fetchDeviceRequest(approvalCode).then((request) => setStep({ kind: "confirm", request }), fail);
  };

  useEffect(() => {
    fetchSignedInPerson().then((person) => {
      const pending = codeToConfirm();
      if (person === undefined) {
        sessionStorage.setItem(storedCodeKey, pending);
        window.location.assign(signInHref(window.location.pathname));
        return;
      }
      sessionStorage.removeItem(storedCodeKey);
      setStep({ kind: "enter" });
      if (pending !== "") lookUp(pending);
    }, fail);
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    lookUp(code);
  };
  const decide = (request: DeviceRequest, decision: "approve" | "deny") => {
    setFailure(undefined);
    decideDevice(request.user_code, decision).then(() => setStep({ kind: "done", decision }), fail);
  };

  return (
    <section>
      <h1>Log in a device</h1>
      {failure !== undefined && <ErrorBanner error={failure} />}
      {step.kind === "enter" && (
        <form onSubmit={submit}>
          <label>
            Code shown by <code>chub login</code>{" "}
            <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="XXXX-XXXX" />
          </label>
          <button type="submit">Continue</button>
        </form>
      )}
      {step.kind === "confirm" && (
        <div>
          <p>
            <strong>{step.request.machine_name}</strong> wants to use chub as you, with code{" "}
            <code>{step.request.user_code}</code>.
          </p>
          <button type="button" onClick={() => decide(step.request, "approve")}>
            Approve
          </button>{" "}
          <button type="button" onClick={() => decide(step.request, "deny")}>
            Deny
          </button>
        </div>
      )}
      {step.kind === "done" && (
        <p>
          {step.decision === "approve"
            ? "Approved. You can go back to your terminal."
            : "Denied. That machine gets no access."}
        </p>
      )}
    </section>
  );
}
