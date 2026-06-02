import assert from "node:assert/strict";
import test from "node:test";
import { assertCanMarkSent, canOpenDraft } from "../src/status.js";

test("lead without approved consent cannot be marked sent", () => {
  assert.throws(() => assertCanMarkSent({ consentStatus: "unknown", messageStatus: "draft_opened" }), /without approved consent/);
});

test("lead can be marked sent only after draft and consent", () => {
  assert.doesNotThrow(() => assertCanMarkSent({ consentStatus: "approved", messageStatus: "draft_opened" }));
  assert.throws(() => assertCanMarkSent({ consentStatus: "approved", messageStatus: "not_started" }), /after a draft/);
});

test("do_not_contact leads cannot open drafts", () => {
  assert.equal(canOpenDraft({ reviewStatus: "approved", consentStatus: "do_not_contact", messageStatus: "not_started" }), false);
});
