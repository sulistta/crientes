import type { BrowserContext, Page } from "playwright-core";
import { chromium } from "playwright-core";
import { getBrowserConfig } from "../config.js";
import type { BrowserConfig } from "../types.js";

async function getCloakBrowserBinaryPath(): Promise<string> {
  const mod = (await import("cloakbrowser")) as {
    ensureBinary?: () => Promise<string>;
  };
  if (!mod.ensureBinary) {
    throw new Error("cloakbrowser ensureBinary API was not found");
  }

  return mod.ensureBinary();
}

export async function launchPersistentAutomationContext(config: BrowserConfig = getBrowserConfig()): Promise<BrowserContext> {
  const executablePath = await getCloakBrowserBinaryPath();

  return chromium.launchPersistentContext(config.profileDir, {
    executablePath,
    headless: false,
    ignoreDefaultArgs: ["--enable-automation"],
    ...(config.proxyServer ? { proxy: { server: config.proxyServer } } : {})
  });
}

export async function ensureTwoPersistentTabs(context: BrowserContext): Promise<{ mapsPage: Page; whatsappPage: Page }> {
  const pages = context.pages();
  const mapsPage = pages[0] ?? (await context.newPage());
  const whatsappPage = pages[1] ?? (await context.newPage());

  await Promise.all([
    mapsPage.goto("https://www.google.com/maps", { waitUntil: "domcontentloaded" }),
    whatsappPage.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded" })
  ]);

  return { mapsPage, whatsappPage };
}
