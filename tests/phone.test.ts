import assert from "node:assert/strict";
import test from "node:test";
import { normalizeBrazilPhoneToE164 } from "../src/phone.js";

test("normalizes BR mobile phone to E.164", () => {
  assert.equal(normalizeBrazilPhoneToE164("(11) 91234-5678"), "+5511912345678");
  assert.equal(normalizeBrazilPhoneToE164("+55 21 99876-5432"), "+5521998765432");
  assert.equal(normalizeBrazilPhoneToE164("048999594285"), "+5548999594285");
});

test("rejects invalid BR phone", () => {
  assert.equal(normalizeBrazilPhoneToE164("123"), null);
  assert.equal(normalizeBrazilPhoneToE164("(10) 91234-5678"), null);
});
