import type { BrowserContext, Page } from "playwright-core";
import { launchPersistentContext, type LaunchPersistentContextOptions } from "cloakbrowser";
import { getBrowserConfig } from "../config.js";
import type { BrowserConfig } from "../types.js";

export function buildCloakPersistentContextOptions(config: BrowserConfig): LaunchPersistentContextOptions {
  return {
    userDataDir: config.profileDir,
    headless: false,
    humanize: true,
    humanPreset: "careful",
    geoip: Boolean(config.proxyServer),
    ...(config.proxyServer ? { proxy: config.proxyServer } : {})
  };
}

export async function launchPersistentAutomationContext(config: BrowserConfig = getBrowserConfig()): Promise<BrowserContext> {
  return launchPersistentContext(buildCloakPersistentContextOptions(config));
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
