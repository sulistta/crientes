import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { extractMapsCardFromFixture } from "../src/parsers/mapsHtml.js";

test("extracts Google Maps fixture without site", () => {
  const html = readFileSync("tests/fixtures/maps-card-no-site.html", "utf8");
  assert.deepEqual(extractMapsCardFromFixture(html), {
    businessName: "Clinica Exemplo",
    phoneRaw: "(11) 91234-5678",
    websiteUrl: null,
    mapsUrl: "https://maps.google.com/?cid=123"
  });
});

test("extracts Google Maps fixture with site", () => {
  const html = readFileSync("tests/fixtures/maps-card-with-site.html", "utf8");
  assert.deepEqual(extractMapsCardFromFixture(html), {
    businessName: "Oficina Com Site",
    phoneRaw: "+55 21 99876-5432",
    websiteUrl: "https://oficina.example",
    mapsUrl: "https://maps.google.com/?cid=456"
  });
});
