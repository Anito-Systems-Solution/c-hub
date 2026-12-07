// The composition root (folder-structure.md): the one place infra adapters are created and handed to features.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ChubError, createLogger, type Logger } from "@chub/core";
import { createDatabase, type Database } from "./shared/database.pg.js";
import {
  GithubAppIdentity,
  peopleRoutes,
  personOfRequest,
  PgCliTokenStore,
  PgDeviceStore,
  PgPersonStore,
  PgSessionStore,
} from "./people/index.js";
import { GithubApp } from "./shared/github-app.github.js";
import { githubWebhookRoute } from "./shared/github-webhook.route.js";
import { PgWebhookDeliveries } from "./shared/webhook-deliveries.pg.js";
import { healthzRoute } from "./shared/healthz.route.js";
import { createHttpServer } from "./shared/http-server.js";
import { loadServerConfig, type ServerConfig } from "./shared/server-config.js";
import { migrateToLatest } from "./shared/sql-migrator.pg.js";
import { webAppRoute } from "./shared/web-app.route.js";
import {
  GithubInstallationRepos,
  GithubProjectPermission,
  PgAccessCache,
  PgWorkspaceStore,
  ProjectAccess,
  workspaceRoutes,
  workspaceWebhookHandlers,
} from "./workspaces/index.js";

const migrationsFolder = fileURLToPath(new URL("../migrations/", import.meta.url));
const webAppFolder = fileURLToPath(new URL("../../web/dist/public/", import.meta.url));
const rootManifest = new URL("../../../package.json", import.meta.url);

function releaseVersion(): string {
  const manifest = JSON.parse(readFileSync(rootManifest, "utf8")) as { version: string };
  return manifest.version;
}

function readConfig(logger: Logger): ServerConfig | undefined {
  try {
    return loadServerConfig(process.env);
  } catch (err) {
    const details = err instanceof ChubError ? err.details : undefined;
    logger.error("config.invalid", err, { details });
    return undefined;
  }
}

function signInDependencies(config: ServerConfig, db: Database) {
  return {
    github: new GithubAppIdentity(config.github),
    people: new PgPersonStore(db),
    sessions: new PgSessionStore(db, () => new Date()),
    devices: new PgDeviceStore(db),
    tokens: new PgCliTokenStore(db, () => new Date()),
  };
}

function signInRoutes(config: ServerConfig, deps: ReturnType<typeof signInDependencies>, logger: Logger) {
  return peopleRoutes({
    deps,
    logger: logger.child({ feature: "people" }),
    publicUrl: config.publicUrl,
    github: config.github,
    now: () => new Date(),
  });
}

function githubApp(config: ServerConfig, logger: Logger): GithubApp {
  return new GithubApp(
    { appId: config.github.appId, privateKey: config.github.appPrivateKey, apiUrl: config.github.apiUrl },
    logger.child({ feature: "workspaces" }),
  );
}

/** The Workspaces and Projects reads, every one behind the repo-access check. */
function workspaceReadRoutes(
  { db, app, people }: { db: Database; app: GithubApp; people: ReturnType<typeof signInDependencies> },
  logger: Logger,
) {
  const store = new PgWorkspaceStore(db);
  const workspacesLogger = logger.child({ feature: "workspaces" });
  const peopleLogger = logger.child({ feature: "people" });
  const access = new ProjectAccess({
    permissions: new GithubProjectPermission(app),
    cache: new PgAccessCache(db),
    workspaces: store,
    logger: workspacesLogger,
    now: () => new Date(),
  });
  return workspaceRoutes({
    store,
    access,
    personOf: personOfRequest(people, peopleLogger),
    appSlug: () => app.appSlug(),
    logger: workspacesLogger,
  });
}

/** `POST /v1/github/webhooks`, with each feature's handlers registered by event name. */
function webhookRoute(config: ServerConfig, deps: { db: Database; app: GithubApp }, logger: Logger) {
  const { db, app } = deps;
  const workspaces = { store: new PgWorkspaceStore(db), repos: new GithubInstallationRepos(app) };
  return githubWebhookRoute({
    secret: config.github.webhookSecret,
    deliveries: new PgWebhookDeliveries(db),
    handlers: workspaceWebhookHandlers(workspaces, logger.child({ feature: "workspaces" })),
    logger: logger.child({ feature: "github-webhooks" }),
  });
}

async function serve(config: ServerConfig, db: Database, logger: Logger): Promise<void> {
  await migrateToLatest(db, migrationsFolder, logger);
  const version = releaseVersion();
  const people = signInDependencies(config, db);
  const app = githubApp(config, logger);
  const server = createHttpServer({
    logger,
    now: () => performance.now(),
    routes: [
      healthzRoute({ db, logger, version }),
      ...signInRoutes(config, people, logger),
      ...workspaceReadRoutes({ db, app, people }, logger),
      webAppRoute({ root: webAppFolder }),
      webhookRoute(config, { db, app }, logger),
    ],
  });
  const shutdown = (): void => {
    void server
      .close()
      .then(() => db.destroy())
      .then(
        () => {
          logger.info("server.stopped");
        },
        (err: unknown) => {
          logger.error("server.stop_failed", err);
          process.exitCode = 1;
        },
      );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  await server.listen({ host: "0.0.0.0", port: config.port });
  logger.info("server.started", { port: config.port, version });
}

async function main(): Promise<void> {
  // CHUB_LOG_LEVEL is only known once the config is read, so a config error goes through a default-level logger.
  const config = readConfig(createLogger({ module: "server" }));
  if (config === undefined) {
    process.exitCode = 1;
    return;
  }
  const logger = createLogger({ module: "server", level: config.logLevel });
  const db = createDatabase(config.databaseUrl, logger);
  try {
    await serve(config, db, logger);
  } catch (err) {
    logger.error("server.start_failed", err);
    await db.destroy();
    process.exitCode = 1;
  }
}

await main();
