import type { Page } from "playwright-core";
import { ensureTwoPersistentTabs, launchPersistentAutomationContext } from "../src/automation/cloak.js";

interface SelectorCheck {
  selector: string;
  count: number;
}

async function countSelectors(page: Page, selectors: string[]): Promise<SelectorCheck[]> {
  const checks: SelectorCheck[] = [];
  for (const selector of selectors) {
    checks.push({ selector, count: await page.locator(selector).count() });
  }

  return checks;
}

async function textSample(page: Page): Promise<string> {
  return page
    .locator("body")
    .innerText({ timeout: 5000 })
    .then((value) => value.replace(/\s+/g, " ").slice(0, 500))
    .catch(() => "");
}

async function inspectGoogleMaps(page: Page): Promise<Record<string, unknown>> {
  const query = process.env.LIVE_MAPS_QUERY ?? "dentistas sao paulo";
  await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(query)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(8000);

  const selectors = [
    '[role="article"]',
    'a[href*="/maps/place/"]',
    'div[role="feed"]',
    "h1",
    'button[aria-label*="Telefone"], button[aria-label*="Phone"]',
    'a[data-item-id="authority"]',
    'a[aria-label*="Website"], a[aria-label*="Site"]'
  ];

  const cards = page.locator('[role="article"], a[href*="/maps/place/"]');
  const firstCardCount = await cards.count();
  let clickedDetail: Record<string, unknown> | null = null;

  if (firstCardCount > 0) {
    await cards.first().click({ timeout: 10000 }).catch(() => undefined);
    await page.waitForTimeout(3000);
    const h1Candidates = await page.locator("h1").evaluateAll((nodes) => nodes.map((node) => node.textContent?.trim() ?? "")).catch(() => []);
    clickedDetail = {
      h1Candidates,
      selectedHeading: [...h1Candidates].reverse().find((value) => value && !/^(Resultados|Patrocinado)/i.test(value)) ?? null,
      phoneCandidates: await page
        .locator('[aria-label*="Telefone"], [aria-label*="Phone"], button[data-item-id^="phone"]')
        .evaluateAll((nodes) => nodes.slice(0, 5).map((node) => ({
          ariaLabel: node.getAttribute("aria-label"),
          text: node.textContent?.trim() ?? ""
        })))
        .catch(() => []),
      websiteCandidates: await page
        .locator('a[data-item-id="authority"], a[aria-label*="Website"], a[aria-label*="Site"]')
        .evaluateAll((nodes) => nodes.slice(0, 5).map((node) => ({
          href: (node as HTMLAnchorElement).href,
          ariaLabel: node.getAttribute("aria-label"),
          text: node.textContent?.trim() ?? ""
        })))
        .catch(() => [])
    };
  }

  return {
    url: page.url(),
    query,
    selectors: await countSelectors(page, selectors),
    clickedDetail,
    sample: await textSample(page)
  };
}

async function inspectWhatsApp(page: Page): Promise<Record<string, unknown>> {
  await page.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(8000);

  const selectors = [
    'canvas[aria-label*="Scan"], canvas',
    '[contenteditable="true"][role="textbox"]',
    'div[contenteditable="true"]',
    '[data-testid="chat-list"]',
    '[aria-label*="Chat"], [aria-label*="Conversa"]',
    'button[aria-label*="Send"], button[aria-label*="Enviar"]'
  ];

  return {
    url: page.url(),
    selectors: await countSelectors(page, selectors),
    sample: await textSample(page)
  };
}

async function main(): Promise<void> {
  const context = await launchPersistentAutomationContext();
  try {
    const { mapsPage, whatsappPage } = await ensureTwoPersistentTabs(context);
    const [googleMaps, whatsapp] = await Promise.all([inspectGoogleMaps(mapsPage), inspectWhatsApp(whatsappPage)]);
    console.log(JSON.stringify({ googleMaps, whatsapp }, null, 2));
  } finally {
    await context.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
