import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { buildWhatsAppDraftUrl, looksLikeWhatsAppDraftReady } from "../src/automation/whatsapp.js";

test("builds WhatsApp draft URL without send action", () => {
  const url = buildWhatsAppDraftUrl({ phoneE164: "+5511912345678" }, "Ola Clinica Exemplo");
  assert.equal(url, "https://web.whatsapp.com/send?phone=5511912345678&text=Ola%20Clinica%20Exemplo");
});

test("detects fixture draft textbox", () => {
  const html = readFileSync("tests/fixtures/whatsapp-draft.html", "utf8");
  assert.equal(looksLikeWhatsAppDraftReady(html), true);
});
