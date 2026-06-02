import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ensureTwoPersistentTabs, launchPersistentAutomationContext } from "../src/automation/cloak.js";
import { collectGoogleMapsLeads } from "../src/automation/maps.js";
import { openWhatsAppDraftViaContact } from "../src/automation/whatsapp.js";
import { AppDb } from "../src/db.js";
import { interpolateTemplate } from "../src/template.js";

async function main(): Promise<void> {
  mkdirSync("data", { recursive: true });
  const dbPath = resolve("data/live-full-flow.sqlite");
  const db = new AppDb(dbPath);
  db.migrate();

  const campaign = db.createCampaign({
    name: `Live smoke ${new Date().toISOString()}`,
    query: process.env.LIVE_FLOW_QUERY ?? "borracharia",
    city: process.env.LIVE_FLOW_CITY ?? "Sao Paulo",
    template: process.env.LIVE_FLOW_TEMPLATE ?? "Ola {{empresa}}, teste de rascunho.",
    limit: Number(process.env.LIVE_FLOW_LIMIT ?? 10),
    revalidateSite: false
  });

  const context = await launchPersistentAutomationContext();
  try {
    const { mapsPage, whatsappPage } = await ensureTwoPersistentTabs(context);
    const collected = await collectGoogleMapsLeads(mapsPage, campaign, campaign.limit);
    const leads = collected.map((lead) => db.upsertCollectedLead(campaign.id, lead)).filter((lead) => lead !== null);
    const uniqueCandidates = [
      ...leads.filter((lead) => lead.siteStatus === "no_site"),
      ...leads.filter((lead) => lead.siteStatus !== "no_site")
    ].filter((lead, index, all) => all.findIndex((item) => item.phoneE164 === lead.phoneE164) === index);

    if (uniqueCandidates.length === 0) {
      throw new Error("No lead with phone was collected from Google Maps");
    }

    const attempts = [];
    let openedDraftLeadId: number | null = null;
    for (const candidate of uniqueCandidates) {
      db.approveLead(candidate.id);
      const approved = db.getLead(candidate.id);

      try {
        const result = await openWhatsAppDraftViaContact(whatsappPage, {
          contactName: approved.businessName,
          phoneE164: approved.phoneE164,
          message: interpolateTemplate(campaign.template, approved)
        });

        if (result.status === "existing_contact_skipped") {
          db.skipExistingContact(approved.id);
          attempts.push({ leadId: approved.id, businessName: approved.businessName, phoneE164: approved.phoneE164, result });
          continue;
        }
        if (result.status === "not_on_whatsapp_skipped") {
          db.skipLead(approved.id, "not_on_whatsapp");
          attempts.push({ leadId: approved.id, businessName: approved.businessName, phoneE164: approved.phoneE164, result });
          continue;
        }

        db.markDraftOpened(approved.id);
        openedDraftLeadId = approved.id;
        attempts.push({ leadId: approved.id, businessName: approved.businessName, phoneE164: approved.phoneE164, result });
        break;
      } catch (error) {
        const screenshotPath = `data/live-full-flow-failure-${approved.id}.png`;
        await whatsappPage.screenshot({ path: screenshotPath, fullPage: true }).catch(() => undefined);
        attempts.push({
          leadId: approved.id,
          businessName: approved.businessName,
          phoneE164: approved.phoneE164,
          result: { status: "failed", error: error instanceof Error ? error.message : String(error), screenshotPath }
        });
        throw error;
      }
    }

    if (openedDraftLeadId === null) {
      const skippedStatuses = attempts.map((attempt) => attempt.result.status).join(", ");
      const report = {
        campaign,
        collectedCount: collected.length,
        attempts,
        note: `No Send click was performed. No new draft was opened; tested candidates ended as: ${skippedStatuses}.`
      };
      writeFileSync("data/live-full-flow-report.json", JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report, null, 2));
      throw new Error(`No new contact candidate produced a draft. Attempt statuses: ${skippedStatuses}.`);
    }

    const finalLead = db.getLead(openedDraftLeadId);
    const report = {
      campaign,
      collectedCount: collected.length,
      selectedLead: finalLead,
      attempts,
      note: "No Send click was performed by this smoke test."
    };
    writeFileSync("data/live-full-flow-report.json", JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await context.close();
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
