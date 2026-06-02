import type { SiteStatus } from "./types.js";

export function classifySiteStatus(websiteUrl: string | null | undefined): SiteStatus {
  const value = websiteUrl?.trim();
  if (!value) {
    return "no_site";
  }

  if (/^(https?:)?\/\//i.test(value) || /^[a-z0-9.-]+\.[a-z]{2,}/i.test(value)) {
    return "has_site";
  }

  return "unknown";
}
