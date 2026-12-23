import { describe, it, expect } from "vitest";
import { expenseFormSchema, createExpenseFormSchema } from "../expense";

describe("Expense Creation Validation Schema", () => {
  const validBase = {
    title: "Dinner",
    description: "Group dinner at restaurant",
    amount: "50.00",
    assetCode: "XLM",
    splitType: "equal" as const,
    shares: [
      { userId: "user-1" },
      { userId: "user-2" },
    ],
    payerUserId: "user-1",
  };

  it("validates a correct expense form successfully", () => {
    const res = expenseFormSchema.safeParse(validBase);
    expect(res.success).toBe(true);
  });

  it("rejects zero or negative amounts", () => {
    const zeroRes = expenseFormSchema.safeParse({ ...validBase, amount: "0" });
    expect(zeroRes.success).toBe(false);

    const negativeRes = expenseFormSchema.safeParse({ ...validBase, amount: "-10.50" });
    expect(negativeRes.success).toBe(false);
  });

  it("rejects empty descriptions or missing required fields", () => {
    const emptyDescRes = expenseFormSchema.safeParse({ ...validBase, description: "   " });
    expect(emptyDescRes.success).toBe(false);

    const noTitleRes = expenseFormSchema.safeParse({ ...validBase, title: "" });
    expect(noTitleRes.success).toBe(false);
  });

  it("validates participant splits correctly for custom amounts", () => {
    const invalidCustom = expenseFormSchema.safeParse({
      ...validBase,
      splitType: "custom",
      amount: "100.00",
      shares: [
        { userId: "user-1", amount: "40.00" },
        { userId: "user-2", amount: "50.00" },
      ],
    });
    expect(invalidCustom.success).toBe(false);

    const validCustom = expenseFormSchema.safeParse({
      ...validBase,
      splitType: "custom",
      amount: "100.00",
      shares: [
        { userId: "user-1", amount: "40.00" },
        { userId: "user-2", amount: "60.00" },
      ],
    });
    expect(validCustom.success).toBe(true);
  });

  it("validates percentage splits sum to 100%", () => {
    const invalidPercent = expenseFormSchema.safeParse({
      ...validBase,
      splitType: "percentage",
      shares: [
        { userId: "user-1", percent: 40 },
        { userId: "user-2", percent: 50 },
      ],
    });
    expect(invalidPercent.success).toBe(false);

    const validPercent = expenseFormSchema.safeParse({
      ...validBase,
      splitType: "percentage",
      shares: [
        { userId: "user-1", percent: 50 },
        { userId: "user-2", percent: 50 },
      ],
    });
    expect(validPercent.success).toBe(true);
  });

  it("enforces group member validation when using factory schema", () => {
    const schema = createExpenseFormSchema({
      memberIds: ["user-1", "user-2"],
    });

    const invalidMember = schema.safeParse({
      ...validBase,
      shares: [{ userId: "user-1" }, { userId: "unknown-user" }],
    });
    expect(invalidMember.success).toBe(false);
  });
});
