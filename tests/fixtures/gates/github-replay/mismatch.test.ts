// M0-14/AC2 fixture: a request the org AC1 cassette doesn't hold. The client copes with the 599, yet the
// scenario must still fail, with a failure bundle naming the unmatched request.
import { expect, test } from "vitest";
import { step, useGithubProxy } from "../../../acceptance/harness/index.js";

test("FX-14/AC2 a request that isn't in the cassette", async () => {
  const proxy = await useGithubProxy();
  proxy.begin({ suite: "harness", kind: "org", scenarioId: "M0-14-AC1", mode: "replay" });
  const response = await step("request the issues", () =>
    fetch(`${proxy.apiUrl}/repos/sandbox-owner/sandbox-repo/issues`),
  );
  console.log(`proxy answered ${String(response.status)} ${await response.text()}`);
  expect(response.status).toBe(599);
});
