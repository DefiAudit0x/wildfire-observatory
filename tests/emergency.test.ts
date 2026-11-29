import { describe, expect, it } from "vitest";
import { EMERGENCY_CONTACTS, emergencyContactsForLocation } from "../src/utils/emergency";

describe("round2 F006: evacuation contacts use the supported location", () => {
  it.each([
    [{ lat: 36.8, lng: 10.1 }, ["198"]],
    [{ lat: 34.15, lng: -6.25 }, ["150"]],
    [{ lat: 36.8, lng: 7.6 }, ["1021", "1070"]],
    [{ lat: 32.9, lng: 13.2 }, ["1415"]],
  ] as const)("selects registry contacts for %j", (location, phones) => {
    expect(emergencyContactsForLocation(location).map((c) => c.phone)).toEqual(phones);
  });
  it("unknown location offers country-labelled choices without guessing", () => {
    for (const location of [null, { lat: 0, lng: 0 }]) {
      expect(emergencyContactsForLocation(location)).toEqual(EMERGENCY_CONTACTS);
      expect(emergencyContactsForLocation(location).every((c) => c.countryAr && c.countryFr)).toBe(true);
    }
  });
});
