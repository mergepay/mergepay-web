/**
 * Issue #1019 — the split-expense form schema rejects every input class the
 * issue names before anything reaches the API or the Stellar network:
 * zero/negative/over-precise amounts, malformed Stellar keys, participants
 * outside the group, and custom/percentage splits that do not match the total.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createExpenseFormSchema, expenseFormSchema } from "../validations/expense";

const base = {
  title: "Groceries",
  description: "Weekly groceries",
  amount: "90",
  assetCode: "XLM",
  assetIssuer: null,
  splitType: "equal" as const,
  shares: [{ userId: "a" }, { userId: "b" }, { userId: "c" }],
  payerUserId: "a",
  memo: null,
  receiptUrl: null,
};

function issuesAt(input: unknown, path: string, schema = expenseFormSchema): string[] {
  const r = schema.safeParse(input);
  if (r.success) return [];
  return r.error.issues.filter((i) => i.path.join(".").startsWith(path)).map((i) => i.message);
}

describe("split-expense form schema (#1019)", () => {
  it("accepts a well-formed equal split", () => {
    assert.equal(expenseFormSchema.safeParse(base).success, true);
  });

  for (const amount of ["0", "0.0000000", "-5", "abc", "1.12345678", ""]) {
    it(`rejects amount ${JSON.stringify(amount)} with an inline amount message`, () => {
      assert.ok(issuesAt({ ...base, amount }, "amount").length > 0);
    });
  }

  it("rejects a malformed Stellar public key with a clear message", () => {
    for (const bad of ["GABC", "S" + "A".repeat(55), "G" + "A".repeat(55), "not-a-key"]) {
      assert.deepEqual(issuesAt({ ...base, assetIssuer: bad }, "assetIssuer"), [
        "Asset issuer must be a valid Stellar public key",
      ]);
    }
  });

  it("accepts a real ed25519 public key", () => {
    // Circle's USDC issuer, also used by expenseSchema tests.
    const key = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    assert.deepEqual(issuesAt({ ...base, assetIssuer: key }, "assetIssuer"), []);
  });

  it("flags a custom split whose shares do not add up to the total", () => {
    const input = {
      ...base,
      splitType: "custom" as const,
      shares: [
        { userId: "a", amount: "30" },
        { userId: "b", amount: "30" },
        { userId: "c", amount: "20" },
      ],
    };
    assert.equal(expenseFormSchema.safeParse(input).success, false);
    assert.ok(issuesAt(input, "shares").length > 0);
  });

  it("accepts a custom split that adds up exactly", () => {
    const input = {
      ...base,
      splitType: "custom" as const,
      shares: [
        { userId: "a", amount: "30" },
        { userId: "b", amount: "30" },
        { userId: "c", amount: "30" },
      ],
    };
    assert.equal(expenseFormSchema.safeParse(input).success, true);
  });

  it("flags percentages that do not add up to 100", () => {
    const input = {
      ...base,
      splitType: "percentage" as const,
      shares: [
        { userId: "a", percent: 50 },
        { userId: "b", percent: 30 },
        { userId: "c", percent: 10 },
      ],
    };
    assert.equal(expenseFormSchema.safeParse(input).success, false);
  });

  it("rejects an empty participant list", () => {
    assert.ok(issuesAt({ ...base, shares: [] }, "shares").length > 0);
  });

  it("rejects a participant who is not in the group", () => {
    const schema = createExpenseFormSchema({ memberIds: ["a", "b"] });
    assert.equal(schema.safeParse(base).success, false);
    assert.equal(createExpenseFormSchema({ memberIds: ["a", "b", "c"] }).safeParse(base).success, true);
  });
});
