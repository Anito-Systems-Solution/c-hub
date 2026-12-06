// The OAuth browser leg (M0-07a): the step between chub's `/auth/github/login` redirect and its callback. In replay
// the proxy hands back the cassette's code; in record and live the machine user signs into github.com in Playwright
// and authorises the test App, and the redirect back to chub is caught before it leaves the browser.
import { createHmac } from "node:crypto";
import type { Locator, Page } from "playwright";
import { browser } from "../browser.js";
import { startedProxy } from "./replay-proxy.js";

const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Decode(text: string): Buffer {
  let bits = "";
  for (const char of text.replaceAll(/[\s=]/g, "").toUpperCase()) {
    const value = base32Alphabet.indexOf(char);
    if (value === -1) throw new Error("BOT_GITHUB_TOTP_SECRET is not base32");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
}

/** The RFC 6238 code (SHA-1, 30 s, 6 digits) GitHub's two-factor page asks for. */
function totp(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set to sign in to github.com outside replay mode`);
  return value;
}

/** Whether `locator` shows up within 5 seconds: GitHub skips pages it doesn't need (2FA, an App already authorised). */
function appears(locator: Locator): Promise<boolean> {
  return locator.waitFor({ state: "visible", timeout: 5_000 }).then(
    () => true,
    () => false,
  );
}

/** Signs the machine user into github.com on `page` and authorises the test App (record and live only). */
export async function signInAndAuthorise(page: Page): Promise<void> {
  if (await appears(page.locator("#login_field"))) {
    await page.fill("#login_field", required("BOT_GITHUB_LOGIN"));
    await page.fill("#password", required("BOT_GITHUB_PASSWORD"));
    await page.click("input[type=submit][name=commit]");
  }
  const otp = page.locator("#app_totp");
  if (await appears(otp)) await otp.fill(totp(required("BOT_GITHUB_TOTP_SECRET")));
  // Only the first sign-in asks the machine user to authorise the test App.
  const authorize = page.locator("button[name=authorize][value=1]");
  if (await appears(authorize)) await authorize.click();
}

async function viaBrowser(authorizeUrl: string, redirectUri: string): Promise<URL> {
  const page = await (await browser()).newPage();
  let caught: ((url: URL) => void) | undefined;
  const callback = new Promise<URL>((resolve) => (caught = resolve));
  await page.route(`${redirectUri}**`, async (route) => {
    caught?.(new URL(route.request().url()));
    await route.abort();
  });
  await page.goto(authorizeUrl).catch((error: unknown) => {
    if (!String(error).includes("ERR_FAILED")) throw error;
  });
  await Promise.race([callback, signInAndAuthorise(page).then(() => callback)]);
  return callback;
}

/**
 * Follows chub's redirect to GitHub's authorize page and returns the callback URL GitHub sends the person back to,
 * with its `code` and `state`. `location` is chub's redirect as the container sees GitHub.
 */
export async function authorize(location: string): Promise<URL> {
  const proxy = startedProxy();
  const authorizeUrl = location.replace(proxy.containerUrls.web, proxy.webUrl);
  const redirectUri = new URL(authorizeUrl).searchParams.get("redirect_uri") ?? "";
  if (proxy.current.mode !== "replay") return viaBrowser(authorizeUrl, redirectUri);
  const answer = await fetch(authorizeUrl, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
  const back = answer.headers.get("location");
  if (back === null) throw new Error(`the proxy's authorize leg answered ${String(answer.status)} without a redirect`);
  return new URL(back);
}

/** The OAuth client chub is given: the test App's in record and live, a stand-in in replay (never matched). */
export function oauthClientEnvironment(mode: string): Record<string, string> {
  if (mode === "replay") return { CHUB_GITHUB_CLIENT_ID: "Iv-replay-client-id" };
  return {
    CHUB_GITHUB_CLIENT_ID: required("TEST_APP_CLIENT_ID"),
    CHUB_GITHUB_CLIENT_SECRET: required("TEST_APP_CLIENT_SECRET"),
  };
}
