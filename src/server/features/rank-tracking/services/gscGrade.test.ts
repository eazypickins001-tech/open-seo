import { describe, expect, it } from "vitest";

import { gradeGsc } from "./gscGrade";

const base = {
  ourPosition: 7,
  gscPosition: 8,
  impressions: 400,
  serpDepth: 20,
  state: "pending",
  confidence: "D",
};

describe("Search Console grading", () => {
  it("upgrades an agreeing pending move to trusted A", () => {
    expect(gradeGsc(base)).toMatchObject({
      agreement: "match",
      state: "trusted",
      confidence: "A",
      upgraded: true,
      clearReasons: true,
    });
  });

  it("flags a rank the SERP tool missed but Google reports", () => {
    const grade = gradeGsc({ ...base, ourPosition: null, gscPosition: 12 });
    expect(grade.agreement).toBe("mismatch");
    expect(grade.state).toBe("suspect");
    expect(grade.confidence).toBe("D");
    expect(grade.addReason).toBe("gsc_says_ranked");
  });

  it("ignores a GSC position outside the tracked depth", () => {
    const grade = gradeGsc({ ...base, ourPosition: null, gscPosition: 25 });
    expect(grade.agreement).toBe("no_data");
    expect(grade.state).toBe("pending");
  });

  it("keeps a wide difference as a mismatch without changing trust", () => {
    const grade = gradeGsc({ ...base, gscPosition: 30, state: "trusted", confidence: "C" });
    expect(grade.agreement).toBe("mismatch");
    expect(grade.state).toBe("trusted");
    expect(grade.confidence).toBe("C");
  });
});