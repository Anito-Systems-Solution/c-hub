import { Command } from "commander";
import { registerLogin, registerLogout } from "./people/index.js";
import { registerStatus } from "./workspaces/index.js";

// tsup replaces CHUB_VERSION with the package version; unbundled runs (tests) have none.
declare const CHUB_VERSION: string | undefined;

const program = new Command("chub").description("chub: the control plane for your coding Agents");
program.version(typeof CHUB_VERSION === "string" ? CHUB_VERSION : "0.0.0-dev");
registerLogin(program);
registerLogout(program);
registerStatus(program);
await program.parseAsync();
