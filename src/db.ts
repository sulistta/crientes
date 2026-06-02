import { DatabaseSync } from "node:sqlite";
import { getDbPath } from "./config.js";
import { normalizeBrazilPhoneToE164 } from "./phone.js";
import { classifySiteStatus } from "./site.js";
import { assertCanMarkSent } from "./status.js";
import { nowIso } from "./time.js";
import type { Campaign, CollectedLead, ConsentStatus, Lead } from "./types.js";

type DbValue = string | number | null;

function boolFromDb(value: number): boolean {
  return value === 1;
}

function campaignFromRow(row: Record<string, DbValue>): Campaign {
  return {
    id: Number(row.id),
    name: String(row.name),
    query: String(row.query),
    city: String(row.city),
    template: String(row.template),
    limit: Number(row.limit_value),
    revalidateSite: boolFromDb(Number(row.revalidate_site)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

function leadFromRow(row: Record<string, DbValue>): Lead {
  return {
    id: Number(row.id),
    campaignId: Number(row.campaign_id),
    businessName: String(row.business_name),
    phoneE164: String(row.phone_e164),
    source: "google_maps",
    websiteUrl: row.website_url === null ? null : String(row.website_url),
    siteStatus: String(row.site_status) as Lead["siteStatus"],
    consentStatus: String(row.consent_status) as Lead["consentStatus"],
    reviewStatus: String(row.review_status) as Lead["reviewStatus"],
    messageStatus: String(row.message_status) as Lead["messageStatus"],
    mapsUrl: row.maps_url === null ? null : String(row.maps_url),
    lastError: row.last_error === null ? null : String(row.last_error),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}

export class AppDb {
  private readonly db: DatabaseSync;

  constructor(path = getDbPath()) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON");
  }

  close(): void {
    this.db.close();
  }

  migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        query TEXT NOT NULL,
        city TEXT NOT NULL,
        template TEXT NOT NULL,
        limit_value INTEGER NOT NULL DEFAULT 1,
        revalidate_site INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS leads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        business_name TEXT NOT NULL,
        phone_e164 TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'google_maps',
        website_url TEXT,
        site_status TEXT NOT NULL CHECK (site_status IN ('unknown', 'has_site', 'no_site')),
        consent_status TEXT NOT NULL DEFAULT 'unknown' CHECK (consent_status IN ('unknown', 'approved', 'do_not_contact')),
        review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'skipped')),
        message_status TEXT NOT NULL DEFAULT 'not_started' CHECK (message_status IN ('not_started', 'draft_opened', 'sent', 'failed', 'skipped')),
        maps_url TEXT,
        last_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (campaign_id, phone_e164)
      );

      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
        lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
    `);
  }

  createCampaign(input: {
    name: string;
    query: string;
    city: string;
    template: string;
    limit: number;
    revalidateSite: boolean;
  }): Campaign {
    const timestamp = nowIso();
    const result = this.db
      .prepare(`
        INSERT INTO campaigns (name, query, city, template, limit_value, revalidate_site, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(input.name, input.query, input.city, input.template, input.limit, input.revalidateSite ? 1 : 0, timestamp, timestamp);

    const campaign = this.getCampaign(Number(result.lastInsertRowid));
    this.recordEvent({ campaignId: campaign.id, type: "campaign_created", payload: input });
    return campaign;
  }

  getCampaign(id: number): Campaign {
    const row = this.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(id) as Record<string, DbValue> | undefined;
    if (!row) {
      throw new Error(`Campaign not found: ${id}`);
    }

    return campaignFromRow(row);
  }

  upsertCollectedLead(campaignId: number, collected: CollectedLead): Lead | null {
    const phoneE164 = normalizeBrazilPhoneToE164(collected.phoneRaw);
    if (!phoneE164) {
      this.recordEvent({ campaignId, type: "lead_rejected_invalid_phone", payload: collected });
      return null;
    }

    const siteStatus = classifySiteStatus(collected.websiteUrl);
    const timestamp = nowIso();
    this.db
      .prepare(`
        INSERT INTO leads (
          campaign_id, business_name, phone_e164, website_url, site_status, maps_url, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(campaign_id, phone_e164) DO UPDATE SET
          business_name = excluded.business_name,
          website_url = excluded.website_url,
          site_status = excluded.site_status,
          maps_url = excluded.maps_url,
          updated_at = excluded.updated_at
      `)
      .run(
        campaignId,
        collected.businessName,
        phoneE164,
        collected.websiteUrl ?? null,
        siteStatus,
        collected.mapsUrl ?? null,
        timestamp,
        timestamp
      );

    const lead = this.getLeadByCampaignAndPhone(campaignId, phoneE164);
    this.recordEvent({ campaignId, leadId: lead.id, type: "lead_collected", payload: collected });
    return lead;
  }

  getLead(id: number): Lead {
    const row = this.db.prepare("SELECT * FROM leads WHERE id = ?").get(id) as Record<string, DbValue> | undefined;
    if (!row) {
      throw new Error(`Lead not found: ${id}`);
    }

    return leadFromRow(row);
  }

  getLeadByCampaignAndPhone(campaignId: number, phoneE164: string): Lead {
    const row = this.db
      .prepare("SELECT * FROM leads WHERE campaign_id = ? AND phone_e164 = ?")
      .get(campaignId, phoneE164) as Record<string, DbValue> | undefined;
    if (!row) {
      throw new Error(`Lead not found: campaign=${campaignId}, phone=${phoneE164}`);
    }

    return leadFromRow(row);
  }

  listLeads(campaignId: number, status?: "pending" | "approved" | "skipped"): Lead[] {
    const sql = status
      ? "SELECT * FROM leads WHERE campaign_id = ? AND review_status = ? ORDER BY id"
      : "SELECT * FROM leads WHERE campaign_id = ? ORDER BY id";
    const rows = status
      ? this.db.prepare(sql).all(campaignId, status)
      : this.db.prepare(sql).all(campaignId);

    return (rows as Record<string, DbValue>[]).map(leadFromRow);
  }

  approveLead(leadId: number): Lead {
    const lead = this.getLead(leadId);
    if (lead.consentStatus === "do_not_contact") {
      this.recordEvent({ campaignId: lead.campaignId, leadId, type: "lead_approval_blocked_dnc" });
      return lead;
    }

    this.updateLeadReviewStatus(leadId, "approved");
    this.recordEvent({ campaignId: lead.campaignId, leadId, type: "lead_approved" });
    return this.getLead(leadId);
  }

  skipLead(leadId: number, reason = "manual_skip"): Lead {
    const lead = this.getLead(leadId);
    this.db
      .prepare("UPDATE leads SET review_status = 'skipped', message_status = 'skipped', last_error = ?, updated_at = ? WHERE id = ?")
      .run(reason, nowIso(), leadId);
    this.recordEvent({ campaignId: lead.campaignId, leadId, type: "lead_skipped", payload: { reason } });
    return this.getLead(leadId);
  }

  skipExistingContact(leadId: number): Lead {
    return this.skipLead(leadId, "existing_contact");
  }

  updateConsent(leadId: number, consentStatus: ConsentStatus): Lead {
    const lead = this.getLead(leadId);
    const timestamp = nowIso();
    if (consentStatus === "do_not_contact") {
      this.db
        .prepare(`
          UPDATE leads
          SET consent_status = ?, review_status = 'skipped', message_status = 'skipped', updated_at = ?
          WHERE id = ?
        `)
        .run(consentStatus, timestamp, leadId);
      this.recordEvent({ campaignId: lead.campaignId, leadId, type: "opt_out_registered" });
      return this.getLead(leadId);
    }

    this.db.prepare("UPDATE leads SET consent_status = ?, updated_at = ? WHERE id = ?").run(consentStatus, timestamp, leadId);
    this.recordEvent({ campaignId: lead.campaignId, leadId, type: "consent_updated", payload: { consentStatus } });
    return this.getLead(leadId);
  }

  markDraftOpened(leadId: number): Lead {
    const lead = this.getLead(leadId);
    if (lead.consentStatus === "do_not_contact") {
      throw new Error("Cannot open draft for do_not_contact lead");
    }

    this.db.prepare("UPDATE leads SET message_status = 'draft_opened', updated_at = ? WHERE id = ?").run(nowIso(), leadId);
    this.recordEvent({ campaignId: lead.campaignId, leadId, type: "draft_opened" });
    return this.getLead(leadId);
  }

  markManualSent(leadId: number): Lead {
    const lead = this.getLead(leadId);
    assertCanMarkSent(lead);
    this.db.prepare("UPDATE leads SET message_status = 'sent', updated_at = ? WHERE id = ?").run(nowIso(), leadId);
    this.recordEvent({ campaignId: lead.campaignId, leadId, type: "manual_send_confirmed" });
    return this.getLead(leadId);
  }

  private updateLeadReviewStatus(leadId: number, status: "approved" | "skipped"): void {
    this.db.prepare("UPDATE leads SET review_status = ?, updated_at = ? WHERE id = ?").run(status, nowIso(), leadId);
  }

  private recordEvent(input: { campaignId?: number; leadId?: number; type: string; payload?: unknown }): void {
    this.db
      .prepare("INSERT INTO events (campaign_id, lead_id, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(input.campaignId ?? null, input.leadId ?? null, input.type, JSON.stringify(input.payload ?? {}), nowIso());
  }
}
