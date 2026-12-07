// The web app's entry point (M0-07b): the shell around the page for the path, mounted on index.html's #root.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { DevicePage } from "./people/device.page";
import { HomePage } from "./shared/home.page";
import { WorkspacesPage } from "./workspaces/workspaces.page";
import { Shell } from "./shared/shell.view";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element to mount chub's web app on");

const pages: Record<string, () => React.JSX.Element> = { "/workspaces": WorkspacesPage, "/device": DevicePage };
const Page = pages[window.location.pathname] ?? HomePage;

createRoot(root).render(
  <StrictMode>
    <Shell>
      <Page />
    </Shell>
  </StrictMode>,
);
