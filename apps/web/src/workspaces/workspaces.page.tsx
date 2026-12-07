import { useEffect, useState } from "react";
import { describeFailure, type FailureReport } from "../shared/api";
import { ErrorBanner } from "../shared/error-banner.view";
import { fetchInstallUrl, fetchWorkspaces, type WorkspaceSummary } from "./api";
import { WorkspaceList } from "./workspace-list.view";

type Loaded = { kind: "loading" } | { kind: "signed-out" } | { kind: "ready"; workspaces: WorkspaceSummary[] };

/** The Workspaces page (`/workspaces`): the Workspaces and Projects the signed-in Person can read. */
export function WorkspacesPage() {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [installUrl, setInstallUrl] = useState<string | undefined>();
  const [failure, setFailure] = useState<FailureReport | undefined>();
  useEffect(() => {
    fetchWorkspaces().then(
      (workspaces) => {
        setLoaded(workspaces === undefined ? { kind: "signed-out" } : { kind: "ready", workspaces });
        if (workspaces?.length === 0)
          fetchInstallUrl().then(setInstallUrl, (err: unknown) => setFailure(describeFailure(err)));
      },
      (err: unknown) => setFailure(describeFailure(err)),
    );
  }, []);
  return (
    <section>
      <h1>Workspaces</h1>
      {failure !== undefined && <ErrorBanner error={failure} />}
      {loaded.kind === "signed-out" && <p>Sign in with GitHub to see your Workspaces.</p>}
      {loaded.kind === "ready" && <WorkspaceList workspaces={loaded.workspaces} installUrl={installUrl} />}
    </section>
  );
}
