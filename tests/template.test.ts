import assert from "node:assert/strict";
import test from "node:test";
import { interpolateTemplate } from "../src/template.js";

test("interpolates empresa placeholder", () => {
  assert.equal(interpolateTemplate("Ola {{empresa}}", { businessName: "Padaria Sol" }), "Ola Padaria Sol");
});

test("requires empresa placeholder", () => {
  assert.throws(() => interpolateTemplate("Ola", { businessName: "Padaria Sol" }), /Template must include/);
});
