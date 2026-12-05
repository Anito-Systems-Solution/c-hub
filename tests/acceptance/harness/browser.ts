// Playwright Chromium for browser steps: one browser per file, one traced context per scenario.
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { onFileEnd, onScenarioEnd, onScenarioFailure } from "./failure-bundle.js";
import { waitFor } from "./wait-for.js";

let launched: Promise<Browser> | undefined;
let context: BrowserContext | undefined;
let isTracing = false;
let isRegistered = false;

async function saveArtifacts(dir: string): Promise<void> {
  if (context === undefined) return;
  const page = context.pages().at(-1);
  if (page !== undefined) await page.screenshot({ path: join(dir, "screenshot.png"), fullPage: true });
  await context.tracing.stop({ path: join(dir, "trace.zip") });
  isTracing = false;
}

async function closeContext(): Promise<void> {
  if (context === undefined) return;
  if (isTracing) await context.tracing.stop();
  await context.close();
  context = undefined;
  isTracing = false;
}

async function closeBrowser(): Promise<void> {
  if (launched !== undefined) await (await launched).close();
}

/** A Chromium context with tracing on, closed after the scenario. A failing scenario keeps its trace and screenshot. */
export async function browser(): Promise<BrowserContext> {
  if (!isRegistered) {
    isRegistered = true;
    onScenarioFailure(saveArtifacts);
    onScenarioEnd(closeContext);
    onFileEnd(closeBrowser);
  }
  await closeContext();
  launched ??= chromium.launch();
  const running = await launched.catch((error: unknown) => {
    launched = undefined;
    throw error;
  });
  context = await running.newContext();
  await context.tracing.start({ screenshots: true, snapshots: true });
  isTracing = true;
  return context;
}

/** Waits until the page's text contains `text`; on timeout the error says `waited <ms>ms for: text "<text>"`. */
export async function waitForText(page: Page, text: string, options: { timeoutMs?: number } = {}): Promise<void> {
  await waitFor(`text "${text}"`, () => page.locator("body").innerText(), {
    ...options,
    until: (body) => body.includes(text),
  });
}
