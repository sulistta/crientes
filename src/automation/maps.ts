import type { Page } from "playwright-core";
import type { Campaign, CollectedLead } from "../types.js";

function mapsSearchUrl(campaign: Campaign): string {
  const q = encodeURIComponent(`${campaign.query} ${campaign.city}`);
  return `https://www.google.com/maps/search/${q}`;
}

export async function collectGoogleMapsLeads(page: Page, campaign: Campaign, limit = campaign.limit): Promise<CollectedLead[]> {
  await page.goto(mapsSearchUrl(campaign), { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);

  const results: CollectedLead[] = [];
  const cards = page.locator('[role="article"], a[href*="/maps/place/"]');
  const cardCount = Math.min(await cards.count(), Math.max(limit * 3, limit));

  for (let index = 0; index < cardCount && results.length < limit; index += 1) {
    const card = cards.nth(index);
    try {
      await card.click({ timeout: 5000 });
      await page.waitForTimeout(1500);
      const lead = await extractCurrentMapsDetail(page);
      if (lead?.businessName && lead.phoneRaw) {
        results.push(lead);
      }
    } catch {
      continue;
    }
  }

  return dedupeByPhone(results).slice(0, limit);
}

async function extractCurrentMapsDetail(page: Page): Promise<CollectedLead | null> {
  const data = await page.evaluate(() => {
    const text = document.body.innerText;
    const heading =
      Array.from(document.querySelectorAll("h1"))
        .map((node) => node.textContent?.trim() ?? "")
        .reverse()
        .find((value) => value && !/^(Resultados|Patrocinado)/i.test(value)) ?? "";
    const phone =
      Array.from(document.querySelectorAll('[aria-label], [data-item-id]'))
        .map((el) => `${el.getAttribute("aria-label") ?? ""} ${el.textContent ?? ""}`)
        .find((value) => /(?:\+55\s*)?\(?\d{2}\)?\s*\d{4,5}[-\s]?\d{4}/.test(value))
        ?.match(/(?:\+55\s*)?\(?\d{2}\)?\s*\d{4,5}[-\s]?\d{4}/)?.[0] ?? "";
    const website =
      (document.querySelector('a[data-item-id="authority"]') as HTMLAnchorElement | null)?.href ??
      Array.from(document.querySelectorAll("a"))
        .map((anchor) => anchor as HTMLAnchorElement)
        .find((anchor) => /website|site/i.test(anchor.getAttribute("aria-label") ?? anchor.textContent ?? ""))?.href ??
      null;

    return {
      businessName: heading,
      phoneRaw: phone,
      websiteUrl: website,
      mapsUrl: location.href,
      text
    };
  });

  if (!data.businessName || !data.phoneRaw) {
    return null;
  }

  return {
    businessName: data.businessName,
    phoneRaw: data.phoneRaw,
    websiteUrl: data.websiteUrl,
    mapsUrl: data.mapsUrl
  };
}

function dedupeByPhone(leads: CollectedLead[]): CollectedLead[] {
  const seen = new Set<string>();
  return leads.filter((lead) => {
    const digits = lead.phoneRaw.replace(/\D/g, "");
    if (seen.has(digits)) {
      return false;
    }

    seen.add(digits);
    return true;
  });
}
