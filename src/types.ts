export type SiteStatus = "unknown" | "has_site" | "no_site";
export type ConsentStatus = "unknown" | "approved" | "do_not_contact";
export type ReviewStatus = "pending" | "approved" | "skipped";
export type MessageStatus = "not_started" | "draft_opened" | "sent" | "failed" | "skipped";

export interface Campaign {
  id: number;
  name: string;
  query: string;
  city: string;
  template: string;
  limit: number;
  revalidateSite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Lead {
  id: number;
  campaignId: number;
  businessName: string;
  phoneE164: string;
  source: "google_maps";
  websiteUrl: string | null;
  siteStatus: SiteStatus;
  consentStatus: ConsentStatus;
  reviewStatus: ReviewStatus;
  messageStatus: MessageStatus;
  mapsUrl: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollectedLead {
  businessName: string;
  phoneRaw: string;
  websiteUrl?: string | null;
  mapsUrl?: string | null;
}

export interface BrowserConfig {
  profileDir: string;
  proxyServer?: string;
}
