import { describe, expect, it } from "vitest";
import { SETTLEMENT_ASSETS } from "../../constants";
import { groupCreationSchema } from "../group";

const CUR = SETTLEMENT_ASSETS[0].code;

const KEY = "G" + "A".repeat(55);

describe("groupCreationSchema (#1080)", () => {
  it("accepts a valid payload", () => {
    const r = groupCreationSchema.safeParse({ name: "Trip", currency: CUR, memberPublicKeys: [{ publicKey: KEY }] });
    expect(r.success).toBe(true);
  });

  it("rejects an empty or over-long name and unsafe characters", () => {
    expect(groupCreationSchema.safeParse({ name: "", currency: CUR }).success).toBe(false);
    expect(groupCreationSchema.safeParse({ name: "x".repeat(51), currency: CUR }).success).toBe(false);
    expect(groupCreationSchema.safeParse({ name: "a<b", currency: CUR }).success).toBe(false);
  });

  it("rejects an unsupported currency and a malformed member key", () => {
    expect(groupCreationSchema.safeParse({ name: "Trip", currency: "NOPE" }).success).toBe(false);
    expect(
      groupCreationSchema.safeParse({ name: "Trip", currency: CUR, memberPublicKeys: [{ publicKey: "bad" }] }).success,
    ).toBe(false);
  });
});
