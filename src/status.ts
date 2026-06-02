import type { ConsentStatus, Lead, MessageStatus, ReviewStatus } from "./types.js";

export function canOpenDraft(lead: Pick<Lead, "reviewStatus" | "consentStatus" | "messageStatus">): boolean {
  return (
    lead.reviewStatus === "approved" &&
    lead.consentStatus !== "do_not_contact" &&
    lead.messageStatus !== "sent" &&
    lead.messageStatus !== "skipped"
  );
}

export function assertCanMarkSent(lead: Pick<Lead, "consentStatus" | "messageStatus">): void {
  if (lead.consentStatus !== "approved") {
    throw new Error("Lead cannot be marked sent without approved consent");
  }

  if (lead.messageStatus !== "draft_opened") {
    throw new Error("Lead can only be marked sent after a draft was opened");
  }
}

export function nextReviewStatus(action: "approve" | "skip"): ReviewStatus {
  return action === "approve" ? "approved" : "skipped";
}

export function normalizeConsentStatus(status: string): ConsentStatus {
  if (status === "unknown" || status === "approved" || status === "do_not_contact") {
    return status;
  }

  throw new Error(`Invalid consent status: ${status}`);
}

export function normalizeMessageStatus(status: string): MessageStatus {
  if (status === "not_started" || status === "draft_opened" || status === "sent" || status === "failed" || status === "skipped") {
    return status;
  }

  throw new Error(`Invalid message status: ${status}`);
}
