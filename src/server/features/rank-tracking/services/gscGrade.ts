/** Pure Search Console grading. No env or database access. */

export const GSC_MATCH_TOLERANCE = 5;
export const GSC_CLOSE_TOLERANCE = 10;

export interface GscGradeInput {
  ourPosition: number | null;
  gscPosition: number;
  impressions: number;
  serpDepth: number;
  state: string;
  confidence: string;
}

export interface GscGrade {
  agreement: "match" | "close" | "mismatch" | "no_data";
  state: string;
  confidence: string;
  addReason?: string;
  clearReasons?: boolean;
  upgraded: boolean;
}

export function gradeGsc(input: GscGradeInput): GscGrade {
  const unchanged: GscGrade = {
    agreement: "no_data",
    state: input.state,
    confidence: input.confidence,
    upgraded: false,
  };

  if (input.impressions <= 0) return unchanged;

  if (input.ourPosition === null) {
    if (input.gscPosition <= input.serpDepth) {
      // Google has impressions for a query the provider could not find at all.
      return {
        agreement: "mismatch",
        state: "suspect",
        confidence: "D",
        addReason: "gsc_says_ranked",
        upgraded: false,
      };
    }
    return unchanged;
  }

  const diff = Math.abs(input.gscPosition - input.ourPosition);

  if (diff <= GSC_MATCH_TOLERANCE) {
    const confirmed =
      input.state === "pending" || input.state === "wobble"
        ? "trusted"
        : input.state;
    const confidence = confirmed === "trusted" ? "A" : input.confidence;
    return {
      agreement: "match",
      state: confirmed,
      confidence,
      clearReasons: confirmed === "trusted",
      upgraded: confidence === "A" && input.confidence !== "A",
    };
  }

  if (diff <= GSC_CLOSE_TOLERANCE) {
    return { ...unchanged, agreement: "close" };
  }

  return { ...unchanged, agreement: "mismatch" };
}
