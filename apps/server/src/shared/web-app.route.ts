import { join, sep } from "node:path";
import fastifyStatic from "@fastify/static";
import { type FastifyReply } from "fastify";
import { type RouteRegistration } from "./http-server.js";

/** Paths that belong to the API: an unknown one is a JSON 404, never the web app's index.html. */
const apiRoots = ["/v1", "/auth", "/healthz"];

function isApiPath(url: string): boolean {
  const [path = ""] = url.split("?");
  return apiRoots.some((root) => path === root || path.startsWith(`${root}/`));
}

/** Vite's hashed asset names change with their content, so they are cached for a year; index.html never is. */
function cacheHeadersFor(root: string): (reply: FastifyReply, path: string) => void {
  const assets = join(root, "assets") + sep;
  return (reply, path) => {
    const isHashedAsset = path.startsWith(assets);
    void reply.header("cache-control", isHashedAsset ? "public, max-age=31536000, immutable" : "no-cache");
  };
}

/**
 * The web app (M0-07b): the built files in `root` (apps/web/dist/public), and `index.html` for every other GET that
 * isn't an API path, so the browser's client routing gets deep links.
 */
export function webAppRoute(options: { root: string }): RouteRegistration {
  return (server) => {
    void server.register(fastifyStatic, {
      root: options.root,
      wildcard: false,
      cacheControl: false,
      setHeaders: cacheHeadersFor(options.root),
    });
    server.get("/*", async (request, reply) => {
      if (isApiPath(request.url)) {
        reply.callNotFound();
        return reply;
      }
      return reply.sendFile("index.html");
    });
  };
}
