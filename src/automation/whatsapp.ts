import type { Page } from "playwright-core";
import { e164ToWhatsAppPhone } from "../phone.js";
import { canOpenDraft } from "../status.js";
import { interpolateTemplate } from "../template.js";
import type { Campaign, Lead } from "../types.js";

interface ClickTargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WhatsAppDraftResult =
  | { status: "draft_opened" }
  | { status: "existing_contact_skipped"; reason: string }
  | { status: "not_on_whatsapp_skipped"; reason: string };

export type WhatsAppSendResult =
  | { status: "sent" }
  | { status: "existing_contact_skipped"; reason: string }
  | { status: "not_on_whatsapp_skipped"; reason: string };

type PhoneSearchResult =
  | { status: "chat_opened" }
  | { status: "existing_contact"; reason: string }
  | { status: "not_on_whatsapp"; reason: string };

export async function openWhatsAppDraft(page: Page, campaign: Campaign, lead: Lead): Promise<void> {
  if (!canOpenDraft(lead)) {
    throw new Error(`Lead ${lead.id} is not eligible for a WhatsApp draft`);
  }

  const message = interpolateTemplate(campaign.template, lead);
  await openWhatsAppDraftViaPhoneSearch(page, {
    phoneE164: lead.phoneE164,
    message
  });
}

export async function openWhatsAppDraftViaPhoneSearch(page: Page, input: { phoneE164: string; message: string }): Promise<WhatsAppDraftResult> {
  const chatResult = await openWhatsAppChatByPhoneSearch(page, input.phoneE164);
  if (chatResult.status === "existing_contact") {
    return { status: "existing_contact_skipped", reason: chatResult.reason };
  }
  if (chatResult.status === "not_on_whatsapp") {
    return { status: "not_on_whatsapp_skipped", reason: chatResult.reason };
  }

  await fillMessageDraftInCurrentChat(page, input.message);
  return { status: "draft_opened" };
}

export async function sendMessageToPhoneSearch(page: Page, input: { phoneE164: string; message: string }): Promise<WhatsAppSendResult> {
  const draftResult = await openWhatsAppDraftViaPhoneSearch(page, input);
  if (draftResult.status !== "draft_opened") {
    return draftResult;
  }

  await clickSend(page);
  return { status: "sent" };
}

export function looksLikeWhatsAppDraftReady(html: string): boolean {
  return /contenteditable=["']true["']/i.test(html) && /role=["']textbox["']/i.test(html);
}

export async function openWhatsAppChatByPhoneSearch(page: Page, phoneE164: string): Promise<PhoneSearchResult> {
  const whatsappDigits = e164ToWhatsAppPhone(phoneE164);

  await closeOpenSidePanel(page);
  await clickNewChat(page);

  const search = page
    .locator(
      'input[placeholder*="Pesquisar"], input[placeholder*="Search"], input[aria-label*="Pesquisar"], input[aria-label*="Search"], div[contenteditable="true"][role="textbox"]'
    )
    .first();
  await search.waitFor({ timeout: 30000 });
  await search.fill(whatsappDigits);

  const resultTarget = await waitForPhoneSearchResult(page, whatsappDigits);

  const unsavedResultAvailable = await hasUnsavedContactSearchSection(page);
  if (!resultTarget) {
    await closeOpenSidePanel(page);
    return { status: "not_on_whatsapp", reason: "number_not_found_in_whatsapp_search" };
  }

  if (!unsavedResultAvailable) {
    await closeOpenSidePanel(page);
    return { status: "existing_contact", reason: "number_already_in_contact_list" };
  }

  await page.mouse.click(resultTarget.x + resultTarget.width / 2, resultTarget.y + resultTarget.height / 2);
  await page.waitForTimeout(2000);
  return { status: "chat_opened" };
}

export async function fillMessageDraftInCurrentChat(page: Page, message: string): Promise<void> {
  const textbox = page.locator('[contenteditable="true"][role="textbox"], div[contenteditable="true"]').last();
  await textbox.waitFor({ timeout: 30000 });
  await textbox.fill(message);
}

export async function sendMessageInCurrentChat(page: Page, message: string): Promise<void> {
  await fillMessageDraftInCurrentChat(page, message);
  await clickSend(page);
}

async function clickNewChat(page: Page): Promise<void> {
  await clickFirstAvailable(page, [
    'button[aria-label="Nova conversa"]',
    'button[aria-label="New chat"]',
    '[aria-label="Nova conversa"]',
    '[aria-label="New chat"]',
    'button:has(span[data-icon="new-chat-outline"])',
    'span[data-icon="new-chat-outline"]'
  ]);
}

async function clickSend(page: Page): Promise<void> {
  await clickFirstAvailable(page, ['button[aria-label="Send"]', 'button[aria-label="Enviar"]', 'span[data-icon="send"]']);
}

async function hasNoSearchResults(page: Page): Promise<boolean> {
  return (await page.getByText(/Nenhum resultado encontrado|No results found/i).count()) > 0;
}

async function hasUnsavedContactSearchSection(page: Page): Promise<boolean> {
  return (await page.getByText(/Não está na sua lista de contatos|Not in your contacts/i).count()) > 0;
}

async function waitForPhoneSearchResult(page: Page, whatsappDigits: string): Promise<ClickTargetRect | null> {
  const deadline = Date.now() + 10000;
  let sawNoResults = false;

  while (Date.now() < deadline) {
    const result = await findPhoneSearchResult(page, whatsappDigits);
    if (result) {
      return result;
    }

    sawNoResults ||= await hasNoSearchResults(page);
    await page.waitForTimeout(sawNoResults ? 800 : 400);
  }

  return null;
}

async function findPhoneSearchResult(page: Page, whatsappDigits: string): Promise<ClickTargetRect | null> {
  return page.evaluate<ClickTargetRect | null>(
    `(expectedDigits => {
      const digitsOnly = value => value.replace(/\\D/g, "");
      const suffix = expectedDigits.slice(-8);
      const visibleRect = element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? rect : null;
      };

      return Array.from(document.querySelectorAll("button, [role='button'], [role='listitem'], div[tabindex='0']"))
        .map(control => {
          const rect = visibleRect(control);
          if (!rect) {
            return null;
          }

          const text = control.textContent || "";
          const textDigits = digitsOnly(text);
          const centerX = rect.left + rect.width / 2;
          const isLeftPane = centerX < Math.min(window.innerWidth * 0.55, 720);
          const isConversationRow = rect.top > 120 && rect.width > 180 && rect.height >= 44 && rect.height <= 140;
          const hasExpectedPhone = textDigits.includes(expectedDigits) || textDigits.includes(suffix);

          return isLeftPane && isConversationRow && hasExpectedPhone
            ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
            : null;
        })
        .filter(item => item !== null)
        .sort((a, b) => a.y - b.y)[0] || null;
    })(${JSON.stringify(whatsappDigits)})`
  );
}

async function closeOpenSidePanel(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const panelIsOpen = (await page.getByText(/Nova conversa|Novo contato|New chat|New contact/i).count()) > 0;
    if (!panelIsOpen) {
      return;
    }

    const closeButton = page
      .locator('button[aria-label="Fechar"], button[aria-label="Close"], button[aria-label="Voltar"], button[aria-label="Back"]')
      .first();
    if ((await closeButton.count()) === 0) {
      return;
    }

    await closeButton.evaluate((node) => (node as HTMLElement).click());
    await page.waitForTimeout(800);
  }
}

async function clickFirstAvailable(page: Page, selectors: string[]): Promise<void> {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if ((await locator.count()) === 0) {
      continue;
    }

    await locator.click({ timeout: 10000 });
    return;
  }

  throw new Error(`None of these selectors were clickable: ${selectors.join(", ")}`);
}
