import type { Page } from "playwright-core";
import { e164ToWhatsAppPhone } from "../phone.js";
import { canOpenDraft } from "../status.js";
import { interpolateTemplate } from "../template.js";
import type { Campaign, Lead } from "../types.js";

export function buildWhatsAppDraftUrl(lead: Pick<Lead, "phoneE164">, message: string): string {
  const phone = e164ToWhatsAppPhone(lead.phoneE164);
  return `https://web.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(message)}`;
}

export async function openWhatsAppDraft(page: Page, campaign: Campaign, lead: Lead): Promise<void> {
  if (!canOpenDraft(lead)) {
    throw new Error(`Lead ${lead.id} is not eligible for a WhatsApp draft`);
  }

  const message = interpolateTemplate(campaign.template, lead);
  await page.goto(buildWhatsAppDraftUrl(lead, message), { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[contenteditable="true"][role="textbox"], div[contenteditable="true"]', { timeout: 120000 });
}

export function looksLikeWhatsAppDraftReady(html: string): boolean {
  return /contenteditable=["']true["']/i.test(html) && /role=["']textbox["']/i.test(html);
}
