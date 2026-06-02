import type { CollectedLead } from "../types.js";

function readAttr(html: string, attr: string): string | null {
  const match = html.match(new RegExp(`${attr}=["']([^"']+)["']`, "i"));
  return match ? decodeHtml(match[1]) : null;
}

function decodeHtml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}

function textContent(html: string): string {
  return decodeHtml(html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
}

export function extractMapsCardFromFixture(html: string, sourceUrl?: string): CollectedLead | null {
  const businessName = readAttr(html, "data-business-name") ?? readAttr(html, "aria-label");
  const phoneRaw = readAttr(html, "data-phone") ?? textContent(html).match(/(?:\+55\s*)?\(?\d{2}\)?\s*\d{4,5}[-\s]?\d{4}/)?.[0];
  const websiteUrl = readAttr(html, "data-website");
  const mapsUrl = readAttr(html, "data-maps-url") ?? sourceUrl ?? null;

  if (!businessName || !phoneRaw) {
    return null;
  }

  return {
    businessName,
    phoneRaw,
    websiteUrl,
    mapsUrl
  };
}
