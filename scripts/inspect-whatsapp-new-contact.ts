import { ensureTwoPersistentTabs, launchPersistentAutomationContext } from "../src/automation/cloak.js";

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

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const name = typeof args.name === "string" ? args.name : "Crientes Teste";
  const phone = typeof args.phone === "string" ? args.phone.replace(/\D/g, "") : "51981912480";
  const context = await launchPersistentAutomationContext();
  try {
    const { whatsappPage } = await ensureTwoPersistentTabs(context);
    await whatsappPage.waitForSelector('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]', { timeout: 120000 });
    await whatsappPage
      .locator('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]')
      .first()
      .click();
    await whatsappPage.getByText(/Novo contato|New contact/i).click({ timeout: 30000 });
    await whatsappPage.waitForTimeout(3000);
    if (process.argv.includes("--country")) {
      await whatsappPage.locator('text=/^[A-Z]{2} \\+\\d+$/').first().click();
      await whatsappPage.waitForTimeout(3000);
    }
    if (process.argv.includes("--filled")) {
      await whatsappPage.locator('[contenteditable="true"][aria-label="Nome"]').fill(name);
      await whatsappPage.locator('input[aria-label="Número de telefone"]').fill(phone);
      await whatsappPage.waitForTimeout(3000);
    }
    if (process.argv.includes("--sync")) {
      await whatsappPage.locator('input[aria-label="Sincronizar contato com celular"]').click();
      await whatsappPage.waitForTimeout(3000);
    }
    if (process.argv.includes("--after-add")) {
      const addButton = await whatsappPage.locator("button, [role='button']").evaluateAll((nodes) => {
        return nodes
          .map((node, index) => {
            const rect = node.getBoundingClientRect();
            return { index, text: node.textContent ?? "", x: rect.left, y: rect.top, width: rect.width, height: rect.height };
          })
          .filter((item) => /Adicionar contato|Add contact/i.test(item.text) && item.width > 0 && item.height > 0)
          .sort((a, b) => b.x - a.x)[0] ?? null;
      });
      if (!addButton) {
        throw new Error("Could not find add contact button");
      }
      await whatsappPage.mouse.click(addButton.x + addButton.width / 2, addButton.y + addButton.height / 2);
      await whatsappPage.waitForTimeout(4000);
    }
    if (process.argv.includes("--screenshot")) {
      await whatsappPage.screenshot({ path: "data/whatsapp-new-contact.png", fullPage: true });
    }

    const report = await whatsappPage.evaluate(`
      (() => {
        const describe = (node) => ({
          tag: node.tagName.toLowerCase(),
          role: node.getAttribute("role"),
          ariaLabel: node.getAttribute("aria-label"),
          placeholder: node.getAttribute("placeholder"),
          type: node.getAttribute("type"),
          text: (node.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 120),
          className: node.getAttribute("class"),
          contenteditable: node.getAttribute("contenteditable")
        });

        return {
          url: location.href,
          inputs: Array.from(document.querySelectorAll("input")).map(describe),
          textareas: Array.from(document.querySelectorAll("textarea")).map(describe),
          contenteditables: Array.from(document.querySelectorAll('[contenteditable="true"]')).map(describe),
          buttons: Array.from(document.querySelectorAll("button, [role='button']")).map(describe),
          actionRects: Array.from(document.querySelectorAll("button, [role='button']"))
            .map((node, index) => {
              const rect = node.getBoundingClientRect();
              return {
                index,
                tag: node.tagName.toLowerCase(),
                role: node.getAttribute("role"),
                ariaLabel: node.getAttribute("aria-label"),
                title: node.getAttribute("title"),
                dataIcon: node.querySelector("[data-icon]")?.getAttribute("data-icon") || node.getAttribute("data-icon"),
                text: (node.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 120),
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height
              };
            })
            .filter((item) => item.width > 0 && item.height > 0),
          labels: Array.from(document.querySelectorAll("label, span, div"))
            .map((node) => (node.textContent || "").trim().replace(/\\s+/g, " "))
            .filter((text) => /Nome|Name|Sobrenome|telefone|phone|Pa[ií]s|Brasil|BR|\\+55|Salvar|Save/i.test(text))
            .slice(0, 80)
        };
      })()
    `);

    console.log(JSON.stringify(report, null, 2));
  } finally {
    await context.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
