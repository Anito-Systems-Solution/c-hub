// The workspaces feature's calls (M0-08b routes): what the signed-in Person can read, and where to install the App.
import { callApi } from "../shared/api";

interface ProjectSummary {
  id: string;
  remote: string;
  default_branch: string | null;
  is_private: boolean;
}

/** One entry of `GET /v1/workspaces`. */
export interface WorkspaceSummary {
  id: string;
  github_login: string;
  status: string;
  projects: ProjectSummary[];
}

/** The Workspaces and Projects the signed-in Person can read on GitHub; undefined when no one is signed in (401). */
export async function fetchWorkspaces(): Promise<WorkspaceSummary[] | undefined> {
  const response = await callApi("/v1/workspaces", {}, [401]);
  if (response.status === 401) return undefined;
  return (await response.json()) as WorkspaceSummary[];
}

/** Where to install chub's GitHub App (`GET /v1/github-app`). */
export async function fetchInstallUrl(): Promise<string> {
  const response = await callApi("/v1/github-app");
  return ((await response.json()) as { install_url: string }).install_url;
}
