import { describe, expect, it } from "vitest";

import { openSecret, sealSecret } from "./secret-box";

const secret = "a-very-long-test-secret-value-1234";

describe("secret box", () => {
  it("round trips a key", async () => {
    const sealed = await sealSecret("sk-or-v1-abcdefghijklmnop", secret);
    expect(sealed).not.toContain("abcdefghijklmnop");
    await expect(openSecret(sealed, secret)).resolves.toBe("sk-or-v1-abcdefghijklmnop");
  });

  it("fails closed with the wrong secret", async () => {
    const sealed = await sealSecret("sk-or-v1-abcdefghijklmnop", secret);
    await expect(openSecret(sealed, `${secret}-other`)).resolves.toBeNull();
  });

  it("rejects malformed input", async () => {
    await expect(openSecret("not-a-sealed-value", secret)).resolves.toBeNull();
  });
});