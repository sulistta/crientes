import { ensureTwoPersistentTabs, launchPersistentAutomationContext } from "../src/automation/cloak.js";

async function main(): Promise<void> {
  const context = await launchPersistentAutomationContext();
  try {
    const { whatsappPage } = await ensureTwoPersistentTabs(context);
    await whatsappPage.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded" });
    await whatsappPage.waitForSelector('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]', { timeout: 120000 });
    await whatsappPage.locator('[aria-label="Nova conversa"], [aria-label="New chat"], span[data-icon="new-chat-outline"]').first().click();
    await whatsappPage.getByText(/Novo contato|New contact/i).click({ timeout: 30000 });
    await whatsappPage.locator('[contenteditable="true"][aria-label="Nome"]').first().fill("Crientes Teste");
    await whatsappPage.locator('text=/^[A-Z]{2} \\+\\d+$/').first().click();
    await whatsappPage.locator('[contenteditable="true"][role="textbox"], input[type="text"]').first().fill("Brasil");
    await whatsappPage.waitForTimeout(1000);
    await whatsappPage
      .locator('button[role="listitem"]:has-text("Brasil"), button[role="listitem"]:has-text("Brazil"), button[role="listitem"]:has-text("+55")')
      .first()
      .evaluate((node) => (node as HTMLElement).click());
    await whatsappPage.locator('input[aria-label="Número de telefone"]').last().fill("51981912480");
    const addButton = await whatsappPage.locator("button").evaluateAll((nodes) => {
      return nodes
        .map((node, index) => {
          const rect = node.getBoundingClientRect();
          return { index, text: node.textContent ?? "", x: rect.left, y: rect.top, width: rect.width, height: rect.height };
        })
        .filter((item) => /Adicionar contato|Add contact/i.test(item.text) && item.width > 0 && item.height > 0)
        .sort((a, b) => b.x - a.x)[0] ?? null;
    });
    if (!addButton) {
      throw new Error("Could not find right-panel add contact button");
    }
    await whatsappPage.mouse.click(addButton.x + addButton.width / 2, addButton.y + addButton.height / 2);
    await whatsappPage.waitForTimeout(3000);
    await whatsappPage.screenshot({ path: "data/whatsapp-after-add-contact.png", fullPage: true });

    const report = await whatsappPage.evaluate(`
      (() => {
        const describe = (node) => ({
          tag: node.tagName.toLowerCase(),
          role: node.getAttribute("role"),
          ariaLabel: node.getAttribute("aria-label"),
          title: node.getAttribute("title"),
          dataIcon: node.getAttribute("data-icon"),
          text: (node.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 120),
          className: node.getAttribute("class")
        });

        return {
          buttons: Array.from(document.querySelectorAll("button, [role='button'], span[data-icon]")).map(describe),
          structuralSaveCandidates: Array.from(document.querySelectorAll("button"))
            .map((node, index) => {
              const rect = node.getBoundingClientRect();
              return {
                index,
                tag: node.tagName.toLowerCase(),
                ariaLabel: node.getAttribute("aria-label"),
                text: (node.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 80),
                x: rect.left,
                y: rect.top,
                width: rect.width,
                height: rect.height
              };
            })
            .filter((item) => item.width > 0 && item.height > 0 && Math.abs(item.width - item.height) <= 16 && item.width >= 40 && item.width <= 90 && item.y > 520),
          checkCandidates: Array.from(document.querySelectorAll("button, [role='button'], span[data-icon]"))
            .map(describe)
            .filter((item) => /check|done|confirm|salvar|save|ok/i.test([item.ariaLabel, item.title, item.dataIcon, item.text].filter(Boolean).join(" ")))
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
