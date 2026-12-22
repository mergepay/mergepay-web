import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EXPENSE_MEMO_REGEX,
  MAX_SHORT_CODE_BYTES,
  PREFIX_BYTES,
  STELLAR_MEMO_MAX_BYTES,
  expenseMemoSchema,
  formatExpenseMemo,
  generateShortCode,
  parseExpenseMemo,
} from "../memoValidation";
import {
  MERGEPAY_MEMO_REGEX,
  SETTLEMENT_MEMO_PREFIX,
  buildMergepayMemo,
  isValidMergepayMemo as isValidOptionalMergepayMemo,
  memoByteLength,
  mergepayMemoSchema,
  validateMergepayMemo,
  validateSettlementMemo,
} from "../validations/memo";

describe("Expense memo formatting and parsing (#1049)", () => {
  describe("formatExpenseMemo", () => {
    it("emits an exact MP:<code> memo for an explicit short code", () => {
      assert.equal(formatExpenseMemo({ shortCode: "dinner-8f3a" }), "MP:dinner-8f3a");
      assert.equal(formatExpenseMemo({ shortCode: "Trip_2026-XY" }), "MP:Trip_2026-XY");
      assert.equal(
        formatExpenseMemo({ shortCode: "a".repeat(MAX_SHORT_CODE_BYTES) }),
        `MP:${"a".repeat(MAX_SHORT_CODE_BYTES)}`
      );
    });

    it("accepts a full memo only through the memo field", () => {
      assert.equal(formatExpenseMemo({ memo: "MP:dinner-8f3a" }), "MP:dinner-8f3a");
      assert.equal(formatExpenseMemo({ memo: "lunch-1a2b" }), "MP:lunch-1a2b");
      assert.equal(formatExpenseMemo({ shortCode: "MP:dinner-8f3a" }), null);
      assert.equal(formatExpenseMemo({ memo: "MP:MP:dinner" }), null);
    });

    it("prefers shortCode over memo, label and title", () => {
      assert.equal(
        formatExpenseMemo({
          shortCode: "code-1",
          memo: "MP:other-2",
          label: "Third",
          title: "Fourth",
          amount: "9",
        }),
        "MP:code-1"
      );
      assert.equal(
        formatExpenseMemo({ memo: "MP:other-2", title: "Dinner", amount: "50" }),
        "MP:other-2"
      );
    });

    it("sanitizes control characters from a provided code", () => {
      assert.equal(formatExpenseMemo({ shortCode: "lunch\x001a2b" }), "MP:lunch1a2b");
      const cleaned = formatExpenseMemo({ memo: "  MP:dinner-\x00\x078f3a  " });
      assert.equal(cleaned, "MP:dinner-8f3a");
      assert.doesNotMatch(cleaned ?? "", /[\x00-\x1f\x7f-\x9f]/);
    });

    it("returns null when no identifier can be derived", () => {
      assert.equal(formatExpenseMemo(null), null);
      assert.equal(formatExpenseMemo(undefined), null);
      assert.equal(formatExpenseMemo({}), null);
      assert.equal(
        formatExpenseMemo({ shortCode: "", memo: "", label: "", title: "   " }),
        null
      );
      assert.equal(formatExpenseMemo({ memo: "MP:" }), null);
      assert.equal(
        formatExpenseMemo({ shortCode: null, memo: null, label: null, title: null }),
        null
      );
    });

    it("returns null for invalid code characters, whitespace and embedded prefixes", () => {
      for (const source of [
        { shortCode: "dinner@8f3a" },
        { shortCode: "dinner 8f3a" },
        { shortCode: "-dinner" },
        { shortCode: "dinner:8f3a" },
        { shortCode: "café-1" },
        { memo: "XP:dinner-8f3a" },
      ]) {
        assert.equal(formatExpenseMemo(source), null, JSON.stringify(source));
      }
    });

    it("returns null when the provided code exceeds the short-code budget", () => {
      assert.equal(
        formatExpenseMemo({ shortCode: "a".repeat(MAX_SHORT_CODE_BYTES + 1) }),
        null
      );
    });

    it("derives a deterministic memo from the label and amount", () => {
      const fromTitle = formatExpenseMemo({ title: "Dinner", amount: "50.00" });
      const fromLabel = formatExpenseMemo({ label: "Dinner", amount: "50.00" });
      assert.equal(fromTitle, fromLabel);
      assert.equal(fromTitle, `MP:${generateShortCode("Dinner", "50.00")}`);
      assert.match(fromTitle ?? "", /^MP:dinner-[0-9a-f]{4}$/);
      assert.equal(new TextEncoder().encode(fromTitle ?? "").length, 14);
      assert.notEqual(
        fromTitle,
        formatExpenseMemo({ title: "Dinner", amount: "60.00" })
      );
      assert.notEqual(
        fromTitle,
        formatExpenseMemo({ label: "Lunch", amount: "50.00" })
      );
    });

    it("uses a zero hash when the amount is absent", () => {
      assert.equal(formatExpenseMemo({ title: "Dinner" }), "MP:dinner-0000");
      assert.equal(formatExpenseMemo({ title: "@@@" }), "MP:settle-0000");
      assert.equal(
        formatExpenseMemo({ title: "", label: "Dinner", amount: "" }),
        "MP:dinner-0000"
      );
    });

    it("treats numeric and string amounts identically", () => {
      assert.equal(
        formatExpenseMemo({ title: "Dinner", amount: 50 }),
        formatExpenseMemo({ title: "Dinner", amount: "50" })
      );
    });

    it("keeps generated memos ASCII-only and within 28 bytes", () => {
      const sources = [
        {
          title: "Super long expense title that will not fit in a Stellar memo",
          amount: "1234.5678901",
        },
        { title: "Crème Brûlée ☕", amount: "12.50" },
        { title: "🍕 Pizza & Beer 🍻", amount: "25.00" },
      ];
      for (const source of sources) {
        const memo = formatExpenseMemo(source);
        assert.ok(memo);
        assert.match(memo, /^MP:[a-z0-9-]+$/);
        assert.match(memo, /-[0-9a-f]{4}$/);
        assert.ok(new TextEncoder().encode(memo).length <= STELLAR_MEMO_MAX_BYTES);
      }
    });
  });

  describe("parseExpenseMemo", () => {
    it("parses a canonical memo into prefix, code and byte length", () => {
      assert.deepEqual(parseExpenseMemo("MP:dinner-8f3a"), {
        valid: true,
        prefix: "MP:",
        shortCode: "dinner-8f3a",
        byteLength: 14,
      });
    });

    it("accepts uppercase, underscores and surrounding whitespace", () => {
      assert.deepEqual(parseExpenseMemo("  MP:Trip_2026-XY \n"), {
        valid: true,
        prefix: "MP:",
        shortCode: "Trip_2026-XY",
        byteLength: 15,
      });
    });

    it("round-trips every generated expense memo", () => {
      for (const source of [
        { title: "Dinner", amount: "50.00" },
        { shortCode: "lunch-1a2b" },
        { memo: "MP:Trip_2026" },
        { title: "Coffee & Cake", amount: 12.5 },
      ]) {
        const memo = formatExpenseMemo(source);
        assert.ok(memo);
        const parsed = parseExpenseMemo(memo);
        assert.equal(parsed.valid, true);
        assert.equal(parsed.prefix, SETTLEMENT_MEMO_PREFIX);
        assert.equal(parsed.shortCode, memo.slice(PREFIX_BYTES));
        assert.equal(parsed.byteLength, new TextEncoder().encode(memo).length);
      }
    });

    it("rejects missing, empty and whitespace-only memos", () => {
      for (const memo of [null, undefined, "", "   ", "\t\n"]) {
        const result = parseExpenseMemo(memo);
        assert.equal(result.valid, false);
        assert.equal(result.byteLength, 0);
        assert.match(result.error ?? "", /Memo is required for expense reconciliation/);
      }
    });

    it("accepts a memo at exactly 28 bytes and rejects one over", () => {
      const maxMemo = `MP:${"a".repeat(MAX_SHORT_CODE_BYTES)}`;
      assert.equal(
        new TextEncoder().encode(maxMemo).length,
        STELLAR_MEMO_MAX_BYTES
      );
      const atLimit = parseExpenseMemo(maxMemo);
      assert.equal(atLimit.valid, true);
      assert.equal(atLimit.byteLength, STELLAR_MEMO_MAX_BYTES);

      const over = parseExpenseMemo(`${maxMemo}a`);
      assert.equal(over.valid, false);
      assert.equal(over.byteLength, STELLAR_MEMO_MAX_BYTES + 1);
      assert.match(
        over.error ?? "",
        /exceeds the Stellar limit of 28 bytes \(currently 29 bytes\)/
      );
    });

    it("counts multi-byte UTF-8 characters toward the limit", () => {
      const overlong = parseExpenseMemo(`MP:${"🌟".repeat(7)}`);
      assert.equal(overlong.valid, false);
      assert.equal(overlong.byteLength, 3 + 28);
      assert.match(overlong.error ?? "", /exceeds the Stellar limit/);

      const withinLimit = parseExpenseMemo("MP:dinner🌟");
      assert.equal(withinLimit.valid, false);
      assert.equal(withinLimit.byteLength, 3 + 6 + 4);
      assert.match(
        withinLimit.error ?? "",
        /characters outside letters, digits, hyphens and underscores/
      );
    });

    it("rejects wrong or malformed prefixes", () => {
      for (const memo of [
        "dinner-8f3a",
        "mp:dinner-8f3a",
        "MPX:dinner",
        "MP :dinner",
        "XMP:dinner",
      ]) {
        const result = parseExpenseMemo(memo);
        assert.equal(result.valid, false);
        assert.match(
          result.error ?? "",
          /must start with the Mergepay prefix "MP:"/
        );
      }
    });

    it("reports an empty code after the prefix", () => {
      for (const memo of ["MP:", "MP:   "]) {
        const result = parseExpenseMemo(memo);
        assert.equal(result.valid, false);
        assert.match(result.error ?? "", /contains no reconciliation code/);
      }
    });

    it("reports a code that starts with a separator", () => {
      for (const memo of ["MP:-dinner", "MP:_dinner"]) {
        const result = parseExpenseMemo(memo);
        assert.equal(result.valid, false);
        assert.match(result.error ?? "", /code must start with a letter or digit/);
      }
    });

    it("rejects invalid characters, control characters and non-ASCII codes", () => {
      for (const memo of [
        "MP:dinner party",
        "MP:dinner@8f3a",
        "MP:dinner\x008f3a",
        "MP:dinner\x1f8f3a",
        "MP:dinner\n8f3a",
        "MP:café-1",
        "MP:MP:dinner",
      ]) {
        const result = parseExpenseMemo(memo);
        assert.equal(result.valid, false, memo);
        assert.match(
          result.error ?? "",
          /characters outside letters, digits, hyphens and underscores/
        );
      }
    });
  });

  describe("expenseMemoSchema and EXPENSE_MEMO_REGEX", () => {
    it("accepts only the ASCII MP:<code> shape", () => {
      for (const memo of ["MP:dinner-8f3a", "MP:Trip_2026", "MP:A1_b2-3"]) {
        assert.equal(EXPENSE_MEMO_REGEX.test(memo), true);
      }
      for (const memo of [
        "MP:",
        "MP:-dinner",
        "MP:MP:dinner",
        "mp:dinner",
        "MP:dinner party",
        "MP:dinner\n",
        "MP:café",
      ]) {
        assert.equal(EXPENSE_MEMO_REGEX.test(memo), false);
      }
    });

    it("accepts generated expense memos and rejects invalid ones", () => {
      const generated = formatExpenseMemo({ title: "Dinner", amount: "50.00" });
      assert.ok(generated);
      assert.equal(expenseMemoSchema.safeParse(generated).success, true);
      assert.equal(expenseMemoSchema.safeParse("MP:dinner_8f3a").success, true);
      assert.equal(expenseMemoSchema.safeParse("MP:dinner party").success, false);
      assert.equal(
        expenseMemoSchema.safeParse("MP:dinner\x008f3a").success,
        false
      );
      assert.equal(
        expenseMemoSchema.safeParse(`MP:${"a".repeat(26)}`).success,
        false
      );
    });
  });

  describe("validations/memo helpers", () => {
    describe("memoByteLength", () => {
      it("counts UTF-8 bytes, not characters", () => {
        assert.equal(memoByteLength("MP:dinner-8f3a"), 14);
        assert.equal(memoByteLength("MP:🍕"), 7);
        assert.equal(memoByteLength(""), 0);
      });
    });

    describe("MERGEPAY_MEMO_REGEX", () => {
      it("matches canonical codes and rejects malformed shapes", () => {
        for (const memo of ["MP:dinner-8f3a", "MP:AB_01-x", "MP:a"]) {
          assert.equal(MERGEPAY_MEMO_REGEX.test(memo), true);
        }
        for (const memo of [
          "MP:",
          "MP:-abc",
          "MP:MP:dinner",
          "mp:dinner",
          "MP:dinner party",
          "MP:dinner\n",
          "MP:café",
          "dinner-8f3a",
        ]) {
          assert.equal(MERGEPAY_MEMO_REGEX.test(memo), false);
        }
      });
    });

    describe("validateMergepayMemo", () => {
      it("treats absent and blank memos as valid when optional", () => {
        for (const memo of [null, undefined, "", "   "]) {
          assert.deepEqual(validateMergepayMemo(memo), {
            valid: true,
            byteLength: 0,
          });
        }
      });

      it("requires a code when the memo is mandatory", () => {
        for (const memo of [null, undefined, "", "   "]) {
          const result = validateMergepayMemo(memo, { required: true });
          assert.equal(result.valid, false);
          assert.equal(result.byteLength, 0);
          assert.match(
            result.error ?? "",
            /Memo is required and must look like MP:dinner-1a2b/
          );
        }
      });

      it("trims pasted whitespace and returns the short code", () => {
        assert.deepEqual(validateMergepayMemo("  MP:dinner-1a2b\n"), {
          valid: true,
          byteLength: 14,
          shortCode: "dinner-1a2b",
        });
      });

      it("enforces the 28-byte limit and reports the observed length", () => {
        const atLimit = validateMergepayMemo(`MP:${"a".repeat(25)}`);
        assert.equal(atLimit.valid, true);
        assert.equal(atLimit.byteLength, 28);

        const over = validateMergepayMemo(`MP:${"a".repeat(26)}`);
        assert.equal(over.valid, false);
        assert.equal(over.byteLength, 29);
        assert.match(over.error ?? "", /29 bytes/);
        assert.match(over.error ?? "", /at most 28/);
      });

      it("distinguishes a wrong prefix from bad code characters", () => {
        const wrongPrefix = validateMergepayMemo("XP:dinner-1a2b");
        assert.equal(wrongPrefix.valid, false);
        assert.match(wrongPrefix.error ?? "", /must start with "MP:"/);

        for (const memo of [
          "MP:",
          "MP:dinner party",
          "MP:dinner\x001a2b",
          "MP:café",
          "MP:MP:dinner",
        ]) {
          const result = validateMergepayMemo(memo);
          assert.equal(result.valid, false, memo);
          assert.match(
            result.error ?? "",
            /may only contain letters, numbers, hyphens, and underscores/
          );
        }
      });
    });

    describe("validateSettlementMemo", () => {
      it("accepts canonical memos including underscores", () => {
        assert.equal(validateSettlementMemo("MP:dinner-8f3a").valid, true);
        assert.equal(validateSettlementMemo("MP:AB_01-x").valid, true);
      });

      it("rejects surrounding whitespace on the exact transaction memo", () => {
        for (const memo of [
          " MP:dinner-1a2b",
          "MP:dinner-1a2b ",
          "\nMP:dinner-1a2b",
        ]) {
          const result = validateSettlementMemo(memo);
          assert.equal(result.valid, false);
          assert.match(
            result.error ?? "",
            /cannot have leading or trailing whitespace/
          );
          assert.equal(result.byteLength, new TextEncoder().encode(memo).length);
        }
      });

      it("rejects required-empty, overlong and malformed transaction memos", () => {
        for (const memo of [null, undefined, ""]) {
          assert.match(validateSettlementMemo(memo).error ?? "", /Memo is required/);
        }
        assert.match(
          validateSettlementMemo(`MP:${"a".repeat(26)}`).error ?? "",
          /Stellar allows at most 28/
        );
        assert.match(
          validateSettlementMemo("MP:dinner party").error ?? "",
          /may only contain/
        );
      });
    });

    describe("isValidMergepayMemo", () => {
      it("follows optional-memo semantics", () => {
        for (const memo of [null, undefined, "", "   ", "MP:dinner-1a2b"]) {
          assert.equal(isValidOptionalMergepayMemo(memo), true);
        }
      });

      it("rejects malformed non-empty memos", () => {
        for (const memo of [
          "XP:dinner-1a2b",
          "MP:",
          "MP:dinner party",
          "MP:dinner\x001a2b",
          `MP:${"a".repeat(26)}`,
        ]) {
          assert.equal(isValidOptionalMergepayMemo(memo), false);
        }
      });
    });

    describe("buildMergepayMemo", () => {
      it("builds the exact MP-prefixed memo from a bare code", () => {
        assert.equal(buildMergepayMemo("dinner-8f3a"), "MP:dinner-8f3a");
        assert.equal(buildMergepayMemo("AB_01-x"), "MP:AB_01-x");
        assert.equal(
          buildMergepayMemo("a".repeat(25)),
          `MP:${"a".repeat(25)}`
        );
      });

      it("returns null for empty, prefixed, malformed or overlong codes", () => {
        for (const code of [
          "",
          "MP:dinner",
          "-dinner",
          "dinner party",
          "café",
          "a".repeat(26),
        ]) {
          assert.equal(buildMergepayMemo(code), null, code);
        }
      });
    });

    describe("mergepayMemoSchema", () => {
      it("normalizes whitespace and empty input", () => {
        const trimmed = mergepayMemoSchema.safeParse("  MP:dinner-1a2b\n");
        assert.equal(trimmed.success, true);
        if (trimmed.success) assert.equal(trimmed.data, "MP:dinner-1a2b");

        const blank = mergepayMemoSchema.safeParse("");
        assert.equal(blank.success, true);
        if (blank.success) assert.equal(blank.data, undefined);

        assert.equal(mergepayMemoSchema.safeParse("   ").success, true);
        assert.equal(mergepayMemoSchema.safeParse(null).success, false);
      });

      it("rejects malformed memos with the validator's error copy", () => {
        const empty = mergepayMemoSchema.safeParse("MP:");
        assert.equal(empty.success, false);
        if (!empty.success) {
          assert.match(empty.error.issues[0]?.message ?? "", /may only contain/);
        }

        const wrongPrefix = mergepayMemoSchema.safeParse("XP:dinner-1a2b");
        assert.equal(wrongPrefix.success, false);
        if (!wrongPrefix.success) {
          assert.match(
            wrongPrefix.error.issues[0]?.message ?? "",
            /must start with "MP:"/
          );
        }

        const overlong = mergepayMemoSchema.safeParse(`MP:${"a".repeat(26)}`);
        assert.equal(overlong.success, false);
        if (!overlong.success) {
          assert.match(overlong.error.issues[0]?.message ?? "", /29 bytes/);
        }

        assert.equal(
          mergepayMemoSchema.safeParse("MP:dinner\x001a2b").success,
          false
        );
      });

      it("accepts a canonical memo unchanged", () => {
        const parsed = mergepayMemoSchema.safeParse("MP:dinner-1a2b");
        assert.equal(parsed.success, true);
        if (parsed.success) assert.equal(parsed.data, "MP:dinner-1a2b");
      });
    });
  });
});
