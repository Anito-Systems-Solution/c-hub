// The web app's entry point (M0-07b): the shell around the home page, mounted on index.html's #root.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HomePage } from "./shared/home.page";
import { WorkspacesPage } from "./workspaces/workspaces.page";
import { Shell } from "./shared/shell.view";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element to mount chub's web app on");

createRoot(root).render(
  <StrictMode>
    <Shell>{window.location.pathname === "/workspaces" ? <WorkspacesPage /> : <HomePage />}</Shell>
  </StrictMode>,
);
