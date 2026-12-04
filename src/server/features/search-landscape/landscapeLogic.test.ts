import { describe, expect, it } from "vitest";

import { hashBody, looksLikeUpdate, plainExcerpt } from "./landscapeLogic";

describe("landscape watch helpers", () => {
  it("hashes identical bodies the same and changed bodies differently", () => {
    expect(hashBody("a")).toBe(hashBody("a"));
    expect(hashBody("a")).not.toBe(hashBody("b"));
  });

  it("recognises update language", () => {
    expect(looksLikeUpdate("The December 2026 core update is rolling out.")).toBe(true);
    expect(looksLikeUpdate("A new ranking system is rolling out")).toBe(true);
    expect(looksLikeUpdate("Contact support for billing questions")).toBe(false);
  });

  it("extracts readable text around an update mention", () => {
    const excerpt = plainExcerpt("<p>Intro</p><h1>Core update</h1><script>x</script><p>Details</p>");
    expect(excerpt).toContain("Core update");
    expect(excerpt).not.toContain("<p>");
    expect(excerpt).not.toContain("x");
  });
});