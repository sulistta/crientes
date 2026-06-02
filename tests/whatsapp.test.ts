import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { looksLikeWhatsAppDraftReady } from "../src/automation/whatsapp.js";

test("detects fixture draft textbox", () => {
  const html = readFileSync("tests/fixtures/whatsapp-draft.html", "utf8");
  assert.equal(looksLikeWhatsAppDraftReady(html), true);
});
