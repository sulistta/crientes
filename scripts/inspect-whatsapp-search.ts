import { mkdirSync, writeFileSync } from "node:fs";
import { ensureTwoPersistentTabs, launchPersistentAutomationContext } from "../src/automation/cloak.js";
import { e164ToWhatsAppPhone, normalizeBrazilPhoneToE164 } from "../src/phone.js";

type Args = Record<string, string | boolean>;

function parseArgs(argv: string[]): Args {
  const args: Args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      continue;
    }

    const key = token.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      args[key] = true;
      continue;
    }

    args[key] = next;
    index += 1;
  }

  return args;
}

function requireString(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing --${key}`);
  }

  return value;
}

async function main(): Promise<void> {
  mkdirSync("data", { recursive: true });
  const args = parseArgs(process.argv.slice(2));
  const phoneE164 = normalizeBrazilPhoneToE164(requireString(args, "phone"));
  if (!phoneE164) {
    throw new Error("Invalid Brazilian phone number");
  }

  const whatsappDigits = e164ToWhatsAppPhone(phoneE164);
  const context = await launchPersistentAutomationContext();
  try {
    const { whatsappPage } = await ensureTwoPersistentTabs(context);
    await whatsappPage.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded" });
    await whatsappPage.waitForSelector('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]', { timeout: 120000 });
    await whatsappPage.locator('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]').first().click();

    const search = whatsappPage
      .locator(
        'input[placeholder*="Pesquisar"], input[placeholder*="Search"], input[aria-label*="Pesquisar"], input[aria-label*="Search"], div[contenteditable="true"][role="textbox"]'
      )
      .first();
    await search.waitFor({ timeout: 30000 });
    await search.fill(whatsappDigits);
    await whatsappPage.waitForTimeout(6000);
    await whatsappPage.screenshot({ path: "data/whatsapp-search.png", fullPage: true });

    const report = await whatsappPage.evaluate(
      `(expectedDigits => {
        const digitsOnly = value => value.replace(/\\D/g, "");
        const describe = (node, index) => {
          const rect = node.getBoundingClientRect();
          const text = (node.textContent || "").trim().replace(/\\s+/g, " ");
          return {
            index,
            tag: node.tagName.toLowerCase(),
            role: node.getAttribute("role"),
            ariaLabel: node.getAttribute("aria-label"),
            placeholder: node.getAttribute("placeholder"),
            text: text.slice(0, 180),
            digits: digitsOnly(text),
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height
          };
        };

        return {
          url: location.href,
          expectedDigits,
          bodyText: document.body.innerText.slice(0, 3000),
          inputs: Array.from(document.querySelectorAll("input, [contenteditable='true']")).map(describe),
          clickables: Array.from(document.querySelectorAll("button, [role='button'], [role='listitem'], div[tabindex='0']"))
            .map(describe)
            .filter(item => item.width > 0 && item.height > 0 && (item.digits.includes(expectedDigits.slice(-8)) || /resultado|contato|comercial|business|not in|lista/i.test(item.text)))
        };
      })(${JSON.stringify(whatsappDigits)})`
    );

    writeFileSync("data/whatsapp-search-report.json", JSON.stringify({ phoneE164, whatsappDigits, report }, null, 2));
    console.log(JSON.stringify({ phoneE164, whatsappDigits, report }, null, 2));
  } finally {
    await context.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
