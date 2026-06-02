import assert from "node:assert/strict";
import test from "node:test";
import { buildCloakPersistentContextOptions } from "../src/automation/cloak.js";

test("builds persistent CloakBrowser options with humanize enabled", () => {
  const options = buildCloakPersistentContextOptions({
    profileDir: "data/browser-profile",
    proxyServer: "http://proxy.example:8080"
  });

  assert.equal(options.userDataDir, "data/browser-profile");
  assert.equal(options.headless, false);
  assert.equal(options.humanize, true);
  assert.equal(options.humanPreset, "careful");
  assert.equal(options.geoip, true);
  assert.equal(options.proxy, "http://proxy.example:8080");
});

test("disables geoip when no proxy is configured", () => {
  const options = buildCloakPersistentContextOptions({
    profileDir: "data/browser-profile"
  });

  assert.equal(options.geoip, false);
  assert.equal(options.proxy, undefined);
});
