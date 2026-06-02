import type { Page } from "playwright-core";
import { canOpenDraft } from "../status.js";
import { interpolateTemplate } from "../template.js";
import type { Campaign, Lead } from "../types.js";

interface ContactParts {
  countryCode: string;
  nationalNumber: string;
}

interface ClickTargetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ContactCreateResult =
  | { status: "created" }
  | { status: "existing_contact"; reason: string }
  | { status: "not_on_whatsapp"; reason: string }
  | { status: "failed"; reason: string };

export async function openWhatsAppDraft(page: Page, campaign: Campaign, lead: Lead): Promise<void> {
  if (!canOpenDraft(lead)) {
    throw new Error(`Lead ${lead.id} is not eligible for a WhatsApp draft`);
  }

  const message = interpolateTemplate(campaign.template, lead);
  await openWhatsAppDraftViaContact(page, {
    contactName: lead.businessName,
    phoneE164: lead.phoneE164,
    message
  });
}

export async function openWhatsAppDraftViaContact(
  page: Page,
  input: { contactName: string; phoneE164: string; message: string }
): Promise<{ status: "draft_opened" | "existing_contact_skipped" | "not_on_whatsapp_skipped"; reason?: string }> {
  const contactResult = await createWhatsAppContact(page, { name: input.contactName, phoneE164: input.phoneE164 });
  if (contactResult.status === "existing_contact") {
    return { status: "existing_contact_skipped", reason: contactResult.reason };
  }
  if (contactResult.status === "not_on_whatsapp") {
    return { status: "not_on_whatsapp_skipped", reason: contactResult.reason };
  }
  if (contactResult.status !== "created") {
    throw new Error(`Contact was not created: ${contactResult.reason}`);
  }

  await openExistingContactChat(page, input.contactName);
  await fillMessageDraftInCurrentChat(page, input.message);
  return { status: "draft_opened" };
}

export function looksLikeWhatsAppDraftReady(html: string): boolean {
  return /contenteditable=["']true["']/i.test(html) && /role=["']textbox["']/i.test(html);
}

export async function createWhatsAppContact(page: Page, input: { name: string; phoneE164: string }): Promise<ContactCreateResult> {
  await closeOpenContactForms(page);
  await clickFirstAvailable(page, [
    'button[aria-label="Nova conversa"]',
    'button[aria-label="New chat"]',
    '[aria-label="Nova conversa"]',
    '[aria-label="New chat"]',
    'button:has(span[data-icon="new-chat-outline"])',
    'span[data-icon="new-chat-outline"]'
  ]);

  await page.getByText(/Novo contato|New contact/i).click({ timeout: 30000 });
  return fillAndSubmitContactForms(page, input);
}

export async function openExistingContactChat(page: Page, nameOrPhone: string): Promise<void> {
  await closeOpenContactForms(page);
  await clickFirstAvailable(page, [
    'button[aria-label="Nova conversa"]',
    'button[aria-label="New chat"]',
    '[aria-label="Nova conversa"]',
    '[aria-label="New chat"]',
    'button:has(span[data-icon="new-chat-outline"])',
    'span[data-icon="new-chat-outline"]'
  ]);

  const search = page.locator('input[placeholder*="Pesquisar"], input[placeholder*="Search"], div[contenteditable="true"]').first();
  await search.waitFor({ timeout: 30000 });
  await search.fill(nameOrPhone);
  await page.waitForTimeout(1500);
  await page.getByText(nameOrPhone, { exact: false }).first().click({ timeout: 30000 });
}

export async function fillMessageDraftInCurrentChat(page: Page, message: string): Promise<void> {
  const textbox = page.locator('[contenteditable="true"][role="textbox"], div[contenteditable="true"]').last();
  await textbox.waitFor({ timeout: 30000 });
  await textbox.fill(message);
}

export async function sendMessageToExistingContact(page: Page, input: { nameOrPhone: string; message: string }): Promise<void> {
  await openExistingContactChat(page, input.nameOrPhone);
  await fillMessageDraftInCurrentChat(page, input.message);
  await clickSend(page);
}

export async function sendMessageInCurrentChat(page: Page, message: string): Promise<void> {
  await fillMessageDraftInCurrentChat(page, message);
  await clickSend(page);
}

async function clickSend(page: Page): Promise<void> {
  await clickFirstAvailable(page, ['button[aria-label="Send"]', 'button[aria-label="Enviar"]', 'span[data-icon="send"]']);
}

function splitE164Phone(phoneE164: string): ContactParts {
  if (!/^\+\d{10,15}$/.test(phoneE164)) {
    throw new Error(`Invalid E.164 phone: ${phoneE164}`);
  }

  if (phoneE164.startsWith("+55")) {
    return { countryCode: "+55", nationalNumber: phoneE164.slice(3) };
  }

  const match = phoneE164.match(/^(\+\d{1,3})(\d{8,12})$/);
  if (!match) {
    throw new Error(`Cannot split phone into country and national number: ${phoneE164}`);
  }

  return { countryCode: match[1], nationalNumber: match[2] };
}

async function fillContactName(page: Page, name: string): Promise<void> {
  const nameInput = page
    .locator(
      '[contenteditable="true"][aria-label="Nome"], [contenteditable="true"][aria-label="Name"], input[placeholder="Nome"], input[placeholder="Name"], input[aria-label="Nome"], input[aria-label="Name"]'
    )
    .first();
  await nameInput.waitFor({ timeout: 30000 });
  await nameInput.fill(name);
}

async function ensureCountryPrefix(page: Page, countryCode: string): Promise<void> {
  const countryField = page.locator('text=/^[A-Z]{2} \\+\\d+$/').first();
  await countryField.waitFor({ timeout: 30000 });
  const current = (await countryField.textContent())?.trim() ?? "";
  if (current.includes(countryCode)) {
    return;
  }

  await countryField.click();
  const countrySearch = page.locator('[contenteditable="true"][role="textbox"], input[type="text"]').first();
  await countrySearch.waitFor({ timeout: 30000 });
  await countrySearch.fill(countryCode === "+55" ? "Brasil" : countryCode);
  await page.waitForTimeout(1000);
  const countryOption =
    countryCode === "+55"
      ? page.locator('button[role="listitem"]:has-text("Brasil"), button[role="listitem"]:has-text("Brazil"), button[role="listitem"]:has-text("+55")').first()
      : page.locator(`button[role="listitem"]:has-text("${countryCode}")`).first();
  await countryOption.waitFor({ timeout: 30000 });
  await countryOption.evaluate((node) => (node as HTMLElement).click());
}

async function fillContactPhone(page: Page, nationalNumber: string): Promise<void> {
  const phoneInput = page
    .locator('input[aria-label="Número de telefone"], input[aria-label="Phone number"], input[placeholder*="telefone"], input[placeholder*="phone"], input[aria-label*="telefone"], input[aria-label*="phone"]')
    .last();
  await phoneInput.waitFor({ timeout: 30000 });
  await phoneInput.fill(nationalNumber);
}

async function fillAndSubmitContactForms(page: Page, input: { name: string; phoneE164: string }): Promise<ContactCreateResult> {
  const phone = splitE164Phone(input.phoneE164);

  await fillContactName(page, input.name);
  await ensureCountryPrefix(page, phone.countryCode);
  await fillContactPhone(page, phone.nationalNumber);

  const advanced = await clickAddContact(page);
  if (!advanced) {
    return { status: "failed", reason: "whatsapp_web_contact_form_has_no_add_contact_control" };
  }

  await page.waitForTimeout(2500);
  if (await contactAlreadyExists(page)) {
    await closeOpenContactForms(page);
    return { status: "existing_contact", reason: "number_already_in_contact_list" };
  }
  if (await contactNotOnWhatsApp(page)) {
    await closeOpenContactForms(page);
    return { status: "not_on_whatsapp", reason: "number_is_not_on_whatsapp" };
  }

  const confirmed = await clickConfirmContact(page, phone.nationalNumber);
  if (!confirmed) {
    if (await hasSecondaryBlankContactForm(page)) {
      await closeOpenContactForms(page);
      return { status: "not_on_whatsapp", reason: "number_did_not_enable_whatsapp_contact_save" };
    }

    const stillOnContactForm = (await page.locator('text=/Novo contato|New contact/i').count()) > 0;
    return stillOnContactForm
      ? { status: "failed", reason: "whatsapp_web_contact_form_has_no_final_check_control" }
      : { status: "created" };
  }

  await page.waitForTimeout(3000);
  if (await contactAlreadyExists(page)) {
    await closeOpenContactForms(page);
    return { status: "existing_contact", reason: "number_already_in_contact_list" };
  }

  await closeOpenContactForms(page);
  return { status: "created" };
}

async function contactAlreadyExists(page: Page): Promise<boolean> {
  return (
    (await page.getByText(/Mostrar contato|Show contact/i).count()) > 0 ||
    (await page.getByText(/já está na sua lista de contatos|already in your contacts/i).count()) > 0
  );
}

async function contactNotOnWhatsApp(page: Page): Promise<boolean> {
  return (await page.getByText(/não está no WhatsApp|not on WhatsApp|isn't on WhatsApp|não usa o WhatsApp/i).count()) > 0;
}

async function hasSecondaryBlankContactForm(page: Page): Promise<boolean> {
  return (
    (await page.getByText(/Novo contato|New contact/i).count()) >= 2 &&
    (await page.locator('[contenteditable="true"][aria-label="Nome"], [contenteditable="true"][aria-label="Name"]').count()) >= 2 &&
    (await page.locator('input[aria-label="Número de telefone"], input[aria-label="Phone number"]').count()) >= 2
  );
}

async function clickAddContact(page: Page): Promise<boolean> {
  const clickedRightPanelButton = await clickRightmostVisibleButtonByText(page, /Adicionar contato|Add contact/i);
  if (clickedRightPanelButton) {
    return true;
  }

  const selectors = [
    'button:has-text("ic-person-addAdicionar contato")',
    'button:has-text("ic-person-addAdd contact")',
    'button:has-text("Adicionar contato")',
    'button:has-text("Add contact")',
    'button[aria-label="Salvar"]',
    'button[aria-label="Save"]',
    'button:has-text("Salvar")',
    'button:has-text("Save")'
  ];
  return clickLastMatchingByPointer(page, selectors, 10000);
}

async function clickRightmostVisibleButtonByText(page: Page, pattern: RegExp): Promise<boolean> {
  const candidate = await page.locator("button").evaluateAll((nodes, source) => {
    const regex = new RegExp(source, "i");
    return nodes
      .map((node, index) => {
        const rect = node.getBoundingClientRect();
        return {
          index,
          text: node.textContent ?? "",
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height
        };
      })
      .filter((item) => regex.test(item.text) && item.width > 0 && item.height > 0)
      .sort((a, b) => b.x - a.x)[0] ?? null;
  }, pattern.source);

  if (!candidate) {
    return false;
  }

  await page.mouse.click(candidate.x + candidate.width / 2, candidate.y + candidate.height / 2);
  return true;
}

async function clickConfirmContact(page: Page, nationalNumber: string): Promise<boolean> {
  const clickedFloatingSave = await clickOriginalContactFormSaveButton(page, nationalNumber);
  if (clickedFloatingSave) {
    return true;
  }

  const selectors = [
    'button:has(span[data-icon="checkmark"])',
    'button:has(span[data-icon="check"])',
    'button:has-text("checkmark")',
    'button:has-text("check")',
    'span[data-icon="checkmark"]',
    'span[data-icon="check"]'
  ];
  return clickLastMatchingByDom(page, selectors, 5000);
}

async function clickOriginalContactFormSaveButton(page: Page, nationalNumber: string): Promise<boolean> {
  const candidate = await page.evaluate<ClickTargetRect | null, string>(
    `expectedPhoneDigits => {
      const digitsOnly = value => value.replace(/\\D/g, "");
      const visibleRect = element => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? rect : null;
      };

      const matchingPhoneInputs = Array.from(document.querySelectorAll("input"))
        .map(input => {
          const rect = visibleRect(input);
          return rect ? { rect, digits: digitsOnly(input.value) } : null;
        })
        .filter(item => item !== null && item.digits.length > 0 && item.digits === expectedPhoneDigits)
        .sort((a, b) => a.rect.left - b.rect.left);

      const phoneInput = matchingPhoneInputs[0];
      if (!phoneInput) {
        return null;
      }

      const viewportWidth = window.innerWidth;
      const samePanelRight = phoneInput.rect.left < viewportWidth / 2 ? viewportWidth / 2 : viewportWidth;
      const samePanelLeft = phoneInput.rect.left < viewportWidth / 2 ? 0 : viewportWidth / 2;
      const minimumActionTop = phoneInput.rect.bottom + 80;

      return Array.from(document.querySelectorAll("button, [role='button']"))
        .map(control => {
          const rect = visibleRect(control);
          if (!rect) {
            return null;
          }

          const text = control.textContent || "";
          const ariaLabel = control.getAttribute("aria-label") || "";
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          const isRoundActionSize = Math.abs(rect.width - rect.height) <= 16 && rect.width >= 40 && rect.width <= 90;
          const isInsideOriginalPanel = centerX >= samePanelLeft && centerX <= samePanelRight;
          const isBelowFilledPhone = rect.top >= minimumActionTop;
          const isExcludedNavigation = /Fechar|Close|Voltar|Back/i.test(text + " " + ariaLabel);
          const isExcludedAddContact = /Adicionar contato|Add contact/i.test(text + " " + ariaLabel);

          return isRoundActionSize && isInsideOriginalPanel && isBelowFilledPhone && !isExcludedNavigation && !isExcludedAddContact
            ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height, centerY }
            : null;
        })
        .filter(item => item !== null)
        .sort((a, b) => b.centerY - a.centerY)[0] || null;
    }`,
    nationalNumber.replace(/\D/g, "")
  );

  if (!candidate) {
    return false;
  }

  await page.mouse.click(candidate.x + candidate.width / 2, candidate.y + candidate.height / 2);
  return true;
}

async function clickFirstMatchingByDom(page: Page, selectors: string[], timeout: number): Promise<boolean> {
  for (const selector of selectors) {
    const locator = page.locator(selector).first();
    if ((await locator.count()) === 0) {
      continue;
    }

    await locator.waitFor({ timeout });
    await locator.evaluate((node) => (node as HTMLElement).click());
    return true;
  }

  return false;
}

async function clickLastMatchingByDom(page: Page, selectors: string[], timeout: number): Promise<boolean> {
  for (const selector of selectors) {
    const locator = page.locator(selector).last();
    if ((await locator.count()) === 0) {
      continue;
    }

    await locator.waitFor({ timeout });
    await locator.evaluate((node) => (node as HTMLElement).click());
    return true;
  }

  return false;
}

async function clickLastMatchingByPointer(page: Page, selectors: string[], timeout: number): Promise<boolean> {
  for (const selector of selectors) {
    const locator = page.locator(selector).last();
    if ((await locator.count()) === 0) {
      continue;
    }

    await locator.waitFor({ timeout });
    await locator.click({ timeout, force: true });
    return true;
  }

  return false;
}

async function closeOpenContactForms(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if ((await page.getByText(/Novo contato|New contact/i).count()) === 0) {
      return;
    }

    const closeButton = page
      .locator('button[aria-label="Fechar"], button[aria-label="Close"], button[aria-label="Voltar"], button[aria-label="Back"]')
      .first();
    if ((await closeButton.count()) === 0) {
      return;
    }

    await closeButton.evaluate((node) => (node as HTMLElement).click());
    await page.waitForTimeout(1000);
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
