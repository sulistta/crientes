import { ensureTwoPersistentTabs, launchPersistentAutomationContext } from "../src/automation/cloak.js";
import { openWhatsAppDraftViaPhoneSearch, sendMessageToPhoneSearch } from "../src/automation/whatsapp.js";
import { normalizeBrazilPhoneToE164 } from "../src/phone.js";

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
  const args = parseArgs(process.argv.slice(2));
  const phoneE164 = normalizeBrazilPhoneToE164(requireString(args, "phone"));
  if (!phoneE164) {
    throw new Error("Invalid Brazilian phone number");
  }

  const message = typeof args.message === "string" && args.message.trim() ? args.message : "Teste";
  const shouldSend = args.send === true;
  const keepOpen = args["keep-open"] === true;
  const context = await launchPersistentAutomationContext();
  try {
    const { whatsappPage } = await ensureTwoPersistentTabs(context);
    await whatsappPage.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded" });
    await Promise.race([
      whatsappPage.waitForSelector('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]', { timeout: 120000 }),
      whatsappPage.waitForSelector("canvas", { timeout: 120000 })
    ]).catch(() => undefined);

    const loggedIn = await whatsappPage
      .locator('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]')
      .count();
    const qrVisible = await whatsappPage.locator("canvas").count();
    let sent = false;
    let resultStatus: string | null = null;
    let resultReason: string | null = null;
    let sendPath: "phone_search" | null = null;
    let status = "unknown";

    if (loggedIn > 0) {
      const result = shouldSend
        ? await sendMessageToPhoneSearch(whatsappPage, { phoneE164, message })
        : await openWhatsAppDraftViaPhoneSearch(whatsappPage, { phoneE164, message });

      resultStatus = result.status;
      resultReason = "reason" in result ? result.reason : null;
      status = result.status;
      if (shouldSend && result.status === "draft_opened") {
        sendPath = "phone_search";
        sent = true;
        await whatsappPage.waitForTimeout(2000);
      }
    } else if (qrVisible > 0) {
      status = "login_required";
    }

    console.log(
      JSON.stringify(
        {
          phoneE164,
          message,
          resultStatus,
          resultReason,
          sendPath,
          status: sent ? "sent" : status,
          note: sent ? "Automatic send was requested with --send and the Send control was clicked." : "No automatic send was performed. Review the draft and click Send manually if appropriate."
        },
        null,
        2
      )
    );

    if (keepOpen) {
      console.log("Browser kept open. Press Ctrl+C in this terminal to close it.");
      await new Promise<void>((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
      });
    }
  } finally {
    await context.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
