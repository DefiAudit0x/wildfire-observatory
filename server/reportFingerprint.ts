import { createHash } from "node:crypto";

export interface ReportFingerprintInput {
  lat: number;
  lng: number;
  locationName: string;
  wilaya: string;
  description: string;
  severity: "low" | "medium" | "high" | "critical";
  reporterType: "citizen" | "volunteer" | "official";
}

export function canonicalReportFingerprint(input: ReportFingerprintInput): string {
  // Only fields that survive the Mesh transport define the idempotency body.
  // The representation is normalized before hashing; raw HTTP serialization is
  // deliberately not part of the contract.
  const canonical = {
    version: 1,
    lat: input.lat,
    lng: input.lng,
    locationName: input.locationName.trim(),
    wilaya: input.wilaya.trim(),
    description: input.description.trim(),
    severity: input.severity,
    reporterType: input.reporterType,
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
