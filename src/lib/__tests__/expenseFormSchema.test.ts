import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  SINGLE_MEMBER_GROUP_MESSAGE,
  createExpenseFormSchema,
  expenseFormSchema,
} from "../validations/expense";

const validExpense = {
  title: "Dinner",
  description: "Team dinner",
  amount: "50.00",
  assetCode: "XLM",
  assetIssuer: null,
  splitType: "equal" as const,
  shares: [{ userId: "user-1" }, { userId: "user-2" }],
  payerUserId: "user-1",
};

const groupSchema = createExpenseFormSchema({
  memberIds: ["user-1", "user-2"],
  supportedAssets: [{ code: "XLM", issuer: null }],
});

describe("createExpenseFormSchema (#765)", () => {
  it("accepts a valid expense", () => {
    assert.equal(groupSchema.safeParse(validExpense).success, true);
  });

  it("rejects zero, negative, and excessive amounts", () => {
    for (const amount of ["0", "-10", "922337203685.4775808"]) {
      const result = groupSchema.safeParse({ ...validExpense, amount });
      assert.equal(result.success, false, `amount ${amount} must be rejected`);
    }

    const atLimit = groupSchema.safeParse({
      ...validExpense,
      amount: "922337203685.4775807",
    });
    assert.equal(atLimit.success, true);
  });

  it("requires a non-empty description", () => {
    for (const description of ["", "   "]) {
      const result = groupSchema.safeParse({ ...validExpense, description });
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0]?.path[0], "description");
      }
    }

    const { description: _description, ...withoutDescription } = validExpense;
    const missing = expenseFormSchema.safeParse(withoutDescription);
    assert.equal(missing.success, false);
    if (!missing.success) {
      assert.equal(missing.error.issues[0]?.path[0], "description");
    }
  });

  it("requires at least one participant", () => {
    const result = groupSchema.safeParse({ ...validExpense, shares: [] });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(result.error.issues[0]?.path[0], "shares");
    }
  });

  it("rejects participants who are not members of the current group", () => {
    const result = groupSchema.safeParse({
      ...validExpense,
      shares: [{ userId: "user-1" }, { userId: "outsider" }],
    });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.ok(result.error.issues.some((issue) => issue.message.includes("not a member")));
    }
  });

  it("rejects a single-member group with a clear message", () => {
    const soloGroup = createExpenseFormSchema({
      memberIds: ["user-1"],
      supportedAssets: [{ code: "XLM", issuer: null }],
    });
    const result = soloGroup.safeParse({
      ...validExpense,
      shares: [{ userId: "user-1" }],
    });

    assert.equal(result.success, false);
    if (!result.success) {
      assert.ok(
        result.error.issues.some((issue) => issue.message === SINGLE_MEMBER_GROUP_MESSAGE)
      );
    }
  });
});
