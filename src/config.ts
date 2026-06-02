import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { BrowserConfig } from "./types.js";

export function getDbPath(): string {
  const dbPath = resolve(process.env.CRIENTES_DB ?? "data/crientes.sqlite");
  mkdirSync(dirname(dbPath), { recursive: true });
  return dbPath;
}

export function getBrowserConfig(): BrowserConfig {
  const profileDir = resolve(process.env.CRIENTES_BROWSER_PROFILE ?? "data/browser-profile");
  mkdirSync(profileDir, { recursive: true });

  return {
    profileDir,
    proxyServer: process.env.CRIENTES_PROXY_SERVER
  };
}
