// Where the CLI token lives: the OS keychain, or `credentials.json` (mode 0600) where there's no keychain service.
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Logger } from "@chub/core";
import { readJsonFile } from "./cli-config.fs.js";

const KEYCHAIN_SERVICE = "chub";

/** The OS keychain, one entry per server URL. Each call throws when no keychain service is available. */
export interface Keychain {
  get(account: string): string | undefined;
  set(account: string, token: string): void;
  /** Returns whether an entry was removed. */
  remove(account: string): boolean;
}

export interface StoredToken {
  token: string;
  store: "keychain" | "file";
}

/** A keychain that says why it can't be used, for every call. */
function unavailableKeychain(reason: string, cause?: unknown): Keychain {
  const fail = (): never => {
    throw new Error(reason, { cause });
  };
  return { get: fail, set: fail, remove: fail };
}

/** `@napi-rs/keyring`, loaded on first use; when it can't load, a keychain that is unavailable. */
export async function loadKeychain(): Promise<Keychain> {
  // On Linux the binding falls back to the kernel's session keyring, which a headless box has but which doesn't
  // outlive the login session. Only a reachable Secret Service counts as a keychain there.
  if (process.platform === "linux" && (process.env.DBUS_SESSION_BUS_ADDRESS ?? "") === "")
    return unavailableKeychain("no Secret Service: DBUS_SESSION_BUS_ADDRESS is unset");
  const loaded = await import("@napi-rs/keyring").then(
    (binding) => binding,
    (cause: unknown) => new Error("the keychain binding couldn't be loaded", { cause }),
  );
  if (loaded instanceof Error) return unavailableKeychain(loaded.message, loaded);
  const entry = (account: string) => new loaded.Entry(KEYCHAIN_SERVICE, account);
  return {
    get: (account) => entry(account).getPassword() ?? undefined,
    set: (account, token) => {
      entry(account).setPassword(token);
    },
    remove: (account) => entry(account).deletePassword(),
  };
}

/**
 * The keychain when there is one, else `<home>/credentials.json`. The first time the keychain turns out to be
 * unavailable it logs `auth.keychain_unavailable` once, as a warning.
 */
export class CredentialStore {
  readonly filePath: string;
  private warned = false;

  constructor(
    private readonly home: string,
    private readonly keychain: Keychain,
    private readonly logger: Logger,
  ) {
    this.filePath = join(home, "credentials.json");
  }

  /** Runs `use` on the keychain; undefined (after one warning) when there's none. */
  private attempt<T>(use: (keychain: Keychain) => T): { value: T } | undefined {
    try {
      return { value: use(this.keychain) };
    } catch (err) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn("auth.keychain_unavailable", { reason: err instanceof Error ? err.message : String(err) });
      }
      return undefined;
    }
  }

  private fileTokens(): Map<string, string> {
    const entries = Object.entries(readJsonFile(this.home, "credentials.json"));
    return new Map(entries.filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  }

  private saveFileTokens(tokens: Map<string, string>): void {
    if (tokens.size === 0) {
      rmSync(this.filePath, { force: true });
      return;
    }
    mkdirSync(this.home, { recursive: true });
    writeFileSync(this.filePath, `${JSON.stringify(Object.fromEntries(tokens), null, 2)}\n`, { mode: 0o600 });
    chmodSync(this.filePath, 0o600);
  }

  read(server: string): StoredToken | undefined {
    const fromKeychain = this.attempt((keychain) => keychain.get(server))?.value;
    if (fromKeychain !== undefined) return { token: fromKeychain, store: "keychain" };
    const fromFile = this.fileTokens().get(server);
    return fromFile === undefined ? undefined : { token: fromFile, store: "file" };
  }

  /** Stores the token and says where it went. */
  write(server: string, token: string): StoredToken["store"] {
    const tokens = this.fileTokens();
    const stored = this.attempt((keychain) => {
      keychain.set(server, token);
    });
    if (stored === undefined) {
      this.saveFileTokens(tokens.set(server, token));
      return "file";
    }
    if (tokens.delete(server)) this.saveFileTokens(tokens);
    return "keychain";
  }

  remove(server: string): void {
    this.attempt((keychain) => keychain.remove(server));
    const tokens = this.fileTokens();
    if (tokens.delete(server)) this.saveFileTokens(tokens);
  }
}
