import type { Lead } from "./types.js";

export function interpolateTemplate(template: string, lead: Pick<Lead, "businessName">): string {
  if (!template.includes("{{empresa}}")) {
    throw new Error("Template must include {{empresa}}");
  }

  return template.replaceAll("{{empresa}}", lead.businessName);
}
