import { type WorkspaceSummary } from "./api";

/** Each Workspace with its Projects (remote and visibility), or, with none, how to install the App. */
export function WorkspaceList({
  workspaces,
  installUrl,
}: {
  workspaces: WorkspaceSummary[];
  installUrl: string | undefined;
}) {
  if (workspaces.length === 0)
    return (
      <p>
        No Workspaces yet. Install the chub GitHub App on your account or org
        {installUrl !== undefined && (
          <>
            : <a href={installUrl}>Install the chub GitHub App</a>
          </>
        )}
      </p>
    );
  return (
    <ul>
      {workspaces.map((workspace) => (
        <li key={workspace.id}>
          <h2>{workspace.github_login}</h2>
          <ul>
            {workspace.projects.map((project) => (
              <li key={project.id}>
                {project.remote} ({project.is_private ? "private" : "public"})
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
