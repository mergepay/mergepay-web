import { describe, it, expect } from "vitest";
import { createExpenseFormSchema } from "../expense";

describe("createExpenseFormSchema", () => {
  const schema = createExpenseFormSchema({
    memberIds: ["user-1", "user-2"],
    supportedAssets: [{ code: "XLM", issuer: null }, { code: "USDC", issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN" }],
  });

  it("accepts a valid expense payload", () => {
    const result = schema.safeParse({
      title: "Dinner",
      description: "Team dinner",
      amount: "50.00",
      assetCode: "XLM",
      payerUserId: "user-1",
      splitType: "equal",
      shares: [
        { userId: "user-1" },
        { userId: "user-2" },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects an empty description", () => {
    const result = schema.safeParse({
      title: "Dinner",
      description: "   ",
      amount: "10",
      assetCode: "XLM",
      payerUserId: "user-1",
      splitType: "equal",
      shares: [{ userId: "user-1" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects negative or zero amounts", () => {
    const zeroResult = schema.safeParse({
      title: "Test",
      description: "Team dinner",
      amount: "0",
      assetCode: "XLM",
      payerUserId: "user-1",
      splitType: "equal",
      shares: [{ userId: "user-1" }],
    });
    expect(zeroResult.success).toBe(false);

    const negativeResult = schema.safeParse({
      title: "Test",
      description: "Team dinner",
      amount: "-10",
      assetCode: "XLM",
      payerUserId: "user-1",
      splitType: "equal",
      shares: [{ userId: "user-1" }],
    });
    expect(negativeResult.success).toBe(false);
  });
});
