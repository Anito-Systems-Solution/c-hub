/** A Workspace's link to GitHub: active while the App is installed, kept but frozen otherwise. */
export type WorkspaceStatus = "active" | "suspended" | "uninstalled";

/** A Workspace (GLOSSARY.md): one team's space, created when chub's GitHub App is installed on its account or org. */
export interface Workspace {
  id: string;
  githubAccountId: number;
  githubLogin: string;
  accountType: string;
  installationId: number;
  status: WorkspaceStatus;
}

/** The GitHub account an installation belongs to, as its webhook names it. */
export type Installation = Omit<Workspace, "id" | "status">;

/** What an `installation` webhook's action does to the Workspace's status; other actions change nothing. */
export function statusAfter(action: string): WorkspaceStatus | undefined {
  const statuses: Record<string, WorkspaceStatus> = {
    deleted: "uninstalled",
    suspend: "suspended",
    unsuspend: "active",
  };
  return statuses[action];
}
