import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findNextEmptySlot,
  findSlotConflict,
  formatSkipReason,
  hexToPastelBg,
  snapMinutesTo15,
} from "./time.ts";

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

  it("detects conflicts against non-all-day external events and active blocks", () => {
    const external = [
      {
        title: "Synced Standup",
        start_time: "2026-12-18T09:00:00Z",
        end_time: "2026-12-18T09:30:00Z",
        is_all_day: false,
      },
      {
        title: "Company Holiday",
        start_time: "2026-12-18T00:00:00Z",
        end_time: "2026-12-19T00:00:00Z",
        is_all_day: true,
      },
    ];
    const blocks = [
      {
        id: "b1",
        title: "Skipped Slot",
        start_time: "2026-12-18T11:00:00Z",
        end_time: "2026-12-18T12:00:00Z",
        state: "SKIPPED",
      },
    ];

    assert.match(
      findSlotConflict(
        new Date("2026-12-18T09:15:00Z"),
        new Date("2026-12-18T10:00:00Z"),
        blocks,
        external
      ) || "",
      /Synced Standup/
    );

    assert.equal(
      findSlotConflict(
        new Date("2026-12-18T11:00:00Z"),
        new Date("2026-12-18T12:00:00Z"),
        blocks,
        external
      ),
      null
    );

    const next = findNextEmptySlot(
      60,
      blocks,
      external,
      new Date("2026-12-18T08:50:00Z")
    );
    assert.equal(next.start.toISOString(), "2026-12-18T09:30:00.000Z");
  });
});
