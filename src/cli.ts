import { readFileSync } from "node:fs";
import { AppDb } from "./db.js";
import { launchPersistentAutomationContext, ensureTwoPersistentTabs } from "./automation/cloak.js";
import { collectGoogleMapsLeads } from "./automation/maps.js";
import { openWhatsAppDraftViaPhoneSearch, sendMessageToPhoneSearch } from "./automation/whatsapp.js";
import { canOpenDraft, normalizeConsentStatus } from "./status.js";
import { interpolateTemplate } from "./template.js";

type Args = Record<string, string | boolean>;

type CampaignSendAttempt =
  | {
      leadId: number;
      businessName: string;
      phoneE164?: string;
      result: { status: "not_eligible" };
    }
  | {
      leadId: number;
      businessName: string;
      phoneE164: string;
      result: Awaited<ReturnType<typeof sendMessageToPhoneSearch>>;
    };

function parseArgs(argv: string[]): { command: string; args: Args } {
  const [command = "help", ...rest] = argv;
  const args: Args = {};

  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) {
      continue;
    }

    const key = token.slice(2);
    const next = rest[index + 1];
    if (!next || next.startsWith("--")) {
      args[key] = true;
      continue;
    }

    args[key] = next;
    index += 1;
  }

  return { command, args };
}

function requireString(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing --${key}`);
  }

  return value;
}

function optionalNumber(args: Args, key: string, fallback: number): number {
  const value = args[key];
  if (typeof value !== "string") {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`--${key} must be a positive integer`);
  }

  return parsed;
}

function printHelp(): void {
  console.log(`
Usage:
  npm run cli -- init
  npm run cli -- campaign:create --name NAME --query NICHO --city CIDADE --template-file PATH [--limit 10] [--revalidate-site]
  npm run cli -- campaign:run --campaign-id ID [--limit 1]
  npm run cli -- campaign:run-send --campaign-id ID [--limit 1]
  npm run cli -- review --campaign-id ID [--status pending|approved|skipped]
  npm run cli -- approve --lead-id ID
  npm run cli -- skip --lead-id ID [--reason TEXT]
  npm run cli -- consent --lead-id ID --status unknown|approved|do_not_contact
  npm run cli -- draft:open --campaign-id ID [--limit 1]
  npm run cli -- manual-sent --lead-id ID
`);
}

async function main(): Promise<void> {
  const { command, args } = parseArgs(process.argv.slice(2));
  const db = new AppDb();
  db.migrate();

  try {
    switch (command) {
      case "init": {
        console.log("Database initialized");
        break;
      }
      case "campaign:create": {
        const template = readFileSync(requireString(args, "template-file"), "utf8");
        const campaign = db.createCampaign({
          name: requireString(args, "name"),
          query: requireString(args, "query"),
          city: requireString(args, "city"),
          template,
          limit: optionalNumber(args, "limit", 1),
          revalidateSite: Boolean(args["revalidate-site"])
        });
        console.log(JSON.stringify(campaign, null, 2));
        break;
      }
      case "campaign:run": {
        const campaign = db.getCampaign(Number(requireString(args, "campaign-id")));
        const limit = optionalNumber(args, "limit", campaign.limit);
        const context = await launchPersistentAutomationContext();
        try {
          const { mapsPage } = await ensureTwoPersistentTabs(context);
          const collected = await collectGoogleMapsLeads(mapsPage, campaign, limit);
          const leads = collected.map((lead) => db.upsertCollectedLead(campaign.id, lead)).filter((lead) => lead !== null);
          console.log(JSON.stringify(leads, null, 2));
        } finally {
          await context.close();
        }
        break;
      }
      case "campaign:run-send": {
        const campaign = db.getCampaign(Number(requireString(args, "campaign-id")));
        const limit = optionalNumber(args, "limit", 1);
        const context = await launchPersistentAutomationContext();
        try {
          const { mapsPage, whatsappPage } = await ensureTwoPersistentTabs(context);
          const collected = await collectGoogleMapsLeads(mapsPage, campaign, limit);
          const leads = collected.map((lead) => db.upsertCollectedLead(campaign.id, lead)).filter((lead) => lead !== null);
          const attempts: CampaignSendAttempt[] = [];

          for (const lead of leads.slice(0, limit)) {
            const consentApproved = db.updateConsent(lead.id, "approved");
            const approved = db.approveLead(consentApproved.id);
            if (!canOpenDraft(approved)) {
              attempts.push({
                leadId: approved.id,
                businessName: approved.businessName,
                phoneE164: approved.phoneE164,
                result: { status: "not_eligible" }
              });
              continue;
            }

            const result = await sendMessageToPhoneSearch(whatsappPage, {
              phoneE164: approved.phoneE164,
              message: interpolateTemplate(campaign.template, approved)
            });

            if (result.status === "existing_contact_skipped") {
              db.skipExistingContact(approved.id);
            } else if (result.status === "not_on_whatsapp_skipped") {
              db.skipLead(approved.id, "not_on_whatsapp");
            } else if (result.status === "sent") {
              db.markDraftOpened(approved.id);
              db.markManualSent(approved.id);
            }

            attempts.push({ leadId: approved.id, businessName: approved.businessName, phoneE164: approved.phoneE164, result });
          }

          console.log(JSON.stringify({ collectedCount: collected.length, attempts }, null, 2));
        } finally {
          await context.close();
        }
        break;
      }
      case "review": {
        const campaignId = Number(requireString(args, "campaign-id"));
        const status = typeof args.status === "string" ? (args.status as "pending" | "approved" | "skipped") : undefined;
        console.table(db.listLeads(campaignId, status));
        break;
      }
      case "approve": {
        console.log(JSON.stringify(db.approveLead(Number(requireString(args, "lead-id"))), null, 2));
        break;
      }
      case "skip": {
        console.log(JSON.stringify(db.skipLead(Number(requireString(args, "lead-id")), typeof args.reason === "string" ? args.reason : undefined), null, 2));
        break;
      }
      case "consent": {
        const status = normalizeConsentStatus(requireString(args, "status"));
        console.log(JSON.stringify(db.updateConsent(Number(requireString(args, "lead-id")), status), null, 2));
        break;
      }
      case "draft:open": {
        const campaign = db.getCampaign(Number(requireString(args, "campaign-id")));
        const limit = optionalNumber(args, "limit", 1);
        const context = await launchPersistentAutomationContext();
        try {
          const { whatsappPage } = await ensureTwoPersistentTabs(context);
          const candidates = db
            .listLeads(campaign.id, "approved")
            .filter((lead) => lead.siteStatus === "no_site" && canOpenDraft(lead))
            .slice(0, limit);
          for (const lead of candidates) {
            const result = await openWhatsAppDraftViaPhoneSearch(whatsappPage, {
              phoneE164: lead.phoneE164,
              message: interpolateTemplate(campaign.template, lead)
            });
            if (result.status === "existing_contact_skipped") {
              db.skipExistingContact(lead.id);
              console.log(`Skipped existing contact for lead ${lead.id}: ${lead.businessName}`);
              continue;
            }
            if (result.status === "not_on_whatsapp_skipped") {
              db.skipLead(lead.id, "not_on_whatsapp");
              console.log(`Skipped non-WhatsApp number for lead ${lead.id}: ${lead.businessName}`);
              continue;
            }

            db.markDraftOpened(lead.id);
            console.log(`Draft opened for lead ${lead.id}: ${lead.businessName}`);
          }
        } finally {
          await context.close();
        }
        break;
      }
      case "manual-sent": {
        console.log(JSON.stringify(db.markManualSent(Number(requireString(args, "lead-id"))), null, 2));
        break;
      }
      case "help":
      default:
        printHelp();
        break;
    }
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
