import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SETTLEMENT_ASSETS } from "../constants";
import { expenseCreationSchema } from "../validation";
import { createExpenseFormSchema, expenseFormSchema } from "../validations/expense";

const memberIds = ["user-a", "user-b"];
const validExpense = {
  title: "Dinner",
  description: "Team dinner",
  amount: "12.5",
  assetCode: "XLM",
  assetIssuer: null,
  splitType: "equal",
  shares: [{ userId: "user-a" }, { userId: "user-b" }],
  payerUserId: "user-a",
};

const groupExpenseSchema = createExpenseFormSchema({
  memberIds,
  supportedAssets: SETTLEMENT_ASSETS,
});

function parse(overrides: Record<string, unknown> = {}) {
  return groupExpenseSchema.safeParse({ ...validExpense, ...overrides });
}

function issueAt(result: ReturnType<typeof parse>, path: string) {
  assert.equal(result.success, false);
  if (result.success) return undefined;
  return result.error.issues.find((issue) => issue.path.join(".") === path);
}

describe("expense creation validation contract", () => {
  it("trims title and description and produces a payload accepted by the API schema", () => {
    const result = parse({ title: "  Dinner  ", description: "  Group meal  " });

    assert.equal(result.success, true);
    if (!result.success) return;
    assert.equal(result.data.title, "Dinner");
    assert.equal(result.data.description, "Group meal");
    assert.equal(expenseCreationSchema.safeParse(result.data).success, true);
  });

  it("requires a non-empty description", () => {
    const missing = parse({ description: undefined });
    assert.equal(missing.success, false);
    assert.equal(issueAt(missing, "description")?.message, "Description is required");

    const blank = parse({ description: "   " });
    assert.equal(issueAt(blank, "description")?.message, "Description cannot be empty");
  });

  it("rejects whitespace-only descriptions on the description path", () => {
    const result = parse({ description: "   \t  " });
    const issue = issueAt(result, "description");

    assert.equal(issue?.message, "Description cannot be empty");
  });

  it("rejects null descriptions because the API contract only allows an optional string", () => {
    const result = parse({ description: null });

    assert.equal(issueAt(result, "description")?.code, "invalid_type");
  });

  it("accepts the 500-character description limit and rejects longer values", () => {
    assert.equal(parse({ description: "x".repeat(500) }).success, true);
    assert.equal(issueAt(parse({ description: "x".repeat(501) }), "description")?.message,
      "Description must be 500 characters or fewer");
  });

  it("accepts equal splits without irrelevant share fields", () => {
    assert.equal(parse().success, true);
  });

  it("requires exact amounts only for custom splits and checks their total exactly", () => {
    const valid = parse({
      amount: "0.3",
      splitType: "custom",
      shares: [
        { userId: "user-a", amount: "0.1" },
        { userId: "user-b", amount: "0.2" },
      ],
    });
    const invalid = parse({
      splitType: "custom",
      shares: [
        { userId: "user-a", amount: "6" },
        { userId: "user-b" },
      ],
    });

    assert.equal(valid.success, true);
    assert.match(issueAt(invalid, "shares.1.amount")?.message ?? "", /amount for every participant/i);
  });

  it("requires percentages only for percentage splits and totals basis points exactly", () => {
    const valid = parse({
      splitType: "percentage",
      shares: [
        { userId: "user-a", percent: 33.33 },
        { userId: "user-b", percent: 66.67 },
      ],
    });
    const invalid = parse({
      splitType: "percentage",
      shares: [
        { userId: "user-a", percent: 33.33 },
        { userId: "user-b", percent: 66.66 },
      ],
    });

    assert.equal(valid.success, true);
    assert.match(issueAt(invalid, "shares")?.message ?? "", /must add up to 100%/i);
  });

  it("rejects empty, duplicate, and non-member participant selections", () => {
    assert.equal(parse({ shares: [] }).success, false);
    assert.match(issueAt(parse({ shares: [{ userId: "user-a" }, { userId: "user-a" }] }), "shares")?.message ?? "", /more than once/i);
    assert.match(issueAt(parse({ shares: [{ userId: "outsider" }] }), "shares.0.userId")?.message ?? "", /not a member/i);
  });

  it("validates currency against the application's supported asset identity", () => {
    const usdc = SETTLEMENT_ASSETS.find((asset) => asset.code === "USDC");
    assert.ok(usdc, "USDC is configured as a settlement asset");
    assert.equal(parse({ assetCode: usdc.code, assetIssuer: usdc.issuer }).success, true);
    assert.equal(parse({ assetCode: "USDC", assetIssuer: null }).success, usdc.issuer === null);
    assert.equal(parse({ assetCode: "EUR" }).success, false);
  });

  it("keeps malformed monetary input and unsupported precision off the payload path", () => {
    for (const amount of ["", "0", "-1", "1e3", "1.00000001", "Infinity"]) {
      assert.equal(expenseFormSchema.safeParse({ ...validExpense, amount }).success, false, amount);
    }
    assert.equal(parse({ amount: "922337203685.4775808" }).success, false);
  });

  it("explicitly tests negative amounts, precision overflows, and invalid participant splits", () => {
    const negResult = parse({ amount: "-10.5" });
    assert.equal(negResult.success, false);

    const precisionResult = parse({ amount: "10.12345678" });
    assert.equal(precisionResult.success, false);

    const badSplitResult = parse({
      splitType: "custom",
      amount: "10",
      shares: [
        { userId: "user-a", amount: "4" },
        { userId: "user-b", amount: "4" },
      ],
    });
    assert.equal(badSplitResult.success, false);
  });

  it("rejects zero and negative amounts with a descriptive amount error", () => {
    for (const amount of ["0", "0.0000000", "-1", "-0.0000001"]) {
      const result = parse({ amount });
      assert.equal(result.success, false, amount);
      assert.match(issueAt(result, "amount")?.message ?? "", /greater than zero|plain number/i);
      assert.equal(expenseCreationSchema.safeParse({ ...validExpense, amount }).success, false, amount);
    }
  });

  it("requires at least one split recipient", () => {
    const result = parse({ shares: [] });
    assert.equal(result.success, false);
    assert.match(issueAt(result, "shares")?.message ?? "", /at least one participant/i);
    assert.equal(
      expenseCreationSchema.safeParse({ ...validExpense, shares: [] }).success,
      false
    );
  });
});
