import { type RouteRegistration } from "../../shared/http-server.js";

/** `GET /v1/github-app`: where to install chub's GitHub App. The slug is read from GitHub once and kept. */
export function installLinkRoute(options: { appSlug: () => Promise<string> }): RouteRegistration {
  return (server) => {
    server.get("/v1/github-app", async () => {
      const slug = await options.appSlug();
      return { slug, install_url: `https://github.com/apps/${slug}/installations/new` };
    });
  };
}
