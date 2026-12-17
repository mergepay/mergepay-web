import { describe, it, expect } from "vitest";
import { groupCreationSchema } from "../../../lib/validations/group";

describe("Group Creation Validation Schema", () => {
  it("rejects empty group name", () => {
    const res = groupCreationSchema.safeParse({
      name: "",
      currency: "USDC",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toContain("Group name is required");
    }
  });

  it("rejects excessively long group names (> 50 characters)", () => {
    const res = groupCreationSchema.safeParse({
      name: "A".repeat(51),
      currency: "USDC",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toContain("cannot exceed 50 characters");
    }
  });

  it("rejects group names with invalid special characters", () => {
    const res = groupCreationSchema.safeParse({
      name: "Apartment<script>",
      currency: "USDC",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toContain("invalid special characters");
    }
  });

  it("rejects invalid Stellar public keys in member list", () => {
    const res = groupCreationSchema.safeParse({
      name: "Trip",
      currency: "USDC",
      memberPublicKeys: [
        { publicKey: "invalid_key" },
      ],
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toContain("Invalid Stellar public key format");
    }
  });

  it("accepts valid group payloads", () => {
    const res = groupCreationSchema.safeParse({
      name: "Roommates",
      currency: "USDC",
      memberPublicKeys: [
        { publicKey: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF" },
      ],
    });
    expect(res.success).toBe(true);
  });
});
