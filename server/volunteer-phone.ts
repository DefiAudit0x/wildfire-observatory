import { wilayasStatus } from "./data.js";
import { wilayaMatches } from "./routes/wilayas.js";

const PHONE_DZ = /^(?:\+213|0)(5|6|7)\d{8}$/;
const PHONE_TN = /^(?:\+216)?[2-9]\d{7}$/;
const PHONE_MA = /^(?:\+212|0)(?:5|6|7)\d{8}$/;
const PHONE_LY = /^(?:\+218|0)[2-9]\d{8}$/;
export const PHONE_RULES = new RegExp(`^(?:${PHONE_DZ.source}|${PHONE_TN.source}|${PHONE_MA.source}|${PHONE_LY.source})$`);
const PHONE_CANDIDATES = [
  { rule: PHONE_DZ, prefix: "+213", region: /^(Algérie|الجزائر) -/i },
  { rule: PHONE_TN, prefix: "+216", region: /^(Tunisie|تونس) -/i },
  { rule: PHONE_MA, prefix: "+212", region: /^(Maroc|المغرب) -/i },
  { rule: PHONE_LY, prefix: "+218", region: /^(Libye|ليبيا) -/i },
];

export function volunteerCountry(wilaya: string): string | undefined {
  const region = wilayasStatus.find((w) => wilayaMatches(wilaya, w.nameAr, w.nameFr));
  return PHONE_CANDIDATES.find((c) => c.region.test(region?.nameFr || wilaya))?.prefix;
}

export function phoneCountry(phone: string): string | undefined {
  return PHONE_CANDIDATES.find((candidate) => phone.startsWith(candidate.prefix))?.prefix;
}

export function nationalPhone(phone: string): string {
  const candidate = PHONE_CANDIDATES.find((c) => phone.startsWith(c.prefix));
  if (!candidate) return phone;
  return (candidate.prefix === "+216" ? "" : "0") + phone.slice(candidate.prefix.length);
}

export function internationalPhone(phone: string, wilaya: string): string {
  if (phone.startsWith("+")) return phone;
  const candidates = PHONE_CANDIDATES.filter((candidate) => candidate.rule.test(phone));
  const country = volunteerCountry(wilaya);
  const candidate = candidates.find((c) => c.prefix === country) ?? candidates[0];
  // registerSchema guarantees a matching rule; only overlapping patterns need a region.
  if (!candidate) return phone;
  return candidate.prefix + (phone.startsWith("0") ? phone.slice(1) : phone);
}
