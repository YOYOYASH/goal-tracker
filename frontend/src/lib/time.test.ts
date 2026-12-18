import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatSkipReason, hexToPastelBg, snapMinutesTo15 } from "./time.ts";

describe("SPARK time & visual helpers", () => {
  it("snaps arbitrary minutes cleanly to 15-minute increments", () => {
    assert.equal(snapMinutesTo15(542), 540);
    assert.equal(snapMinutesTo15(548), 555);
    assert.equal(snapMinutesTo15(562), 555);
  });

  it("derives readable pastel backgrounds from goal hex colors", () => {
    assert.equal(hexToPastelBg("#2563EB", 0.11), "rgba(37, 99, 235, 0.11)");
  });

  it("formats skip reasons cleanly", () => {
    assert.equal(formatSkipReason("LOW_ENERGY"), "Low Energy");
    assert.equal(formatSkipReason("EXTERNAL_INTERRUPTION"), "External Interruption");
  });
});
