import { describe, expect, it } from "vitest";
import { formatSkipReason, hexToPastelBg, snapMinutesTo15 } from "./time";

describe("SPARK time & visual helpers", () => {
  it("snaps arbitrary minutes cleanly to 15-minute increments", () => {
    expect(snapMinutesTo15(542)).toBe(540);
    expect(snapMinutesTo15(548)).toBe(555);
    expect(snapMinutesTo15(562)).toBe(555);
  });

  it("derives readable pastel backgrounds from goal hex colors", () => {
    expect(hexToPastelBg("#2563EB", 0.11)).toBe("rgba(37, 99, 235, 0.11)");
  });

  it("formats skip reasons cleanly", () => {
    expect(formatSkipReason("LOW_ENERGY")).toBe("Low Energy");
    expect(formatSkipReason("EXTERNAL_INTERRUPTION")).toBe("External Interruption");
  });
});
