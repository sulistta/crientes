import assert from "node:assert/strict";
import test from "node:test";
import { classifySiteStatus } from "../src/site.js";

test("classifies missing site", () => {
  assert.equal(classifySiteStatus(null), "no_site");
  assert.equal(classifySiteStatus(""), "no_site");
});

test("classifies website presence", () => {
  assert.equal(classifySiteStatus("https://example.com"), "has_site");
  assert.equal(classifySiteStatus("example.com"), "has_site");
});
