import { expect, test } from "vitest";
import { canonicalRemote } from "../../src/workspaces/domain/canonical-remote.js";

test("a repo's full name becomes github.com/<owner>/<repo>, lower-cased", () => {
  expect(canonicalRemote("Sandbox-Owner/Sandbox.Repo")).toBe("github.com/sandbox-owner/sandbox.repo");
});

test("clone URLs of the same repo give the same remote", () => {
  const remotes = [
    "https://github.com/Octo/Hello-World.git",
    "https://github.com/octo/hello-world",
    "git@github.com:Octo/Hello-World.git",
    "ssh://git@github.com/octo/hello-world.git",
    "ssh://git@github.com/octo/hello-world",
    "github.com/Octo/Hello-World",
  ].map(canonicalRemote);
  expect(new Set(remotes)).toEqual(new Set(["github.com/octo/hello-world"]));
});

test("anything that isn't one owner and one repo is refused", () => {
  for (const bad of ["", "octo", "octo/", "/repo", "octo/hello/world", "https://gitlab.com/octo/repo"])
    expect(() => canonicalRemote(bad), bad).toThrow(/not a GitHub repo/);
});
