/**
 * Issue #1031 — splitting never loses or invents a stroop.
 *
 * Sweeps prime participant counts and awkward totals through every split
 * entry point and asserts the shares sum back to the exact total, differ by
 * at most one stroop for equal splits, and give leftover stroops to the
 * earliest participants (deterministic, order-stable).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  allocateEqualRemainder,
  computeSharesAmounts,
  fromStroops,
  splitByPercentage,
  splitEqual,
  toStroops,
} from "../split";

const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 97];
const TOTALS = ["10.00", "0.0000001", "0.0000013", "1", "33.3333333", "100.01", "999999.9999999", "922337203685.4775807"];

const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
const people = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);

describe("splitEqual across prime participant counts (#1031)", () => {
  for (const total of TOTALS) {
    for (const n of PRIMES) {
      it(`${total} over ${n} sums exactly and stays within one stroop`, () => {
        const shares = splitEqual(total, people(n)).map((s) => toStroops(s.amount));
        assert.equal(sum(shares), toStroops(total));
        const max = shares.reduce((a, b) => (a > b ? a : b));
        const min = shares.reduce((a, b) => (a < b ? a : b));
        assert.ok(max - min <= 1n);
        // Leftover stroops go to the first participants, never the last.
        for (let i = 1; i < shares.length; i++) assert.ok(shares[i - 1] >= shares[i]);
      });
    }
  }

  it("10.00 over 3 gives the extra stroop to the first participant", () => {
    assert.deepEqual(
      splitEqual("10.00", ["a", "b", "c"]).map((s) => s.amount),
      ["3.3333334", "3.3333333", "3.3333333"]
    );
  });

  it("is deterministic: the same input always yields the same shares", () => {
    const first = splitEqual("100.01", people(7));
    for (let i = 0; i < 5; i++) assert.deepEqual(splitEqual("100.01", people(7)), first);
  });
});

describe("percentage and weighted splits keep the total (#1031)", () => {
  it("three thirds of a percent-awkward total sum exactly", () => {
    const out = splitByPercentage("100.0000001", [
      { userId: "a", percent: 33.333333 },
      { userId: "b", percent: 33.333333 },
      { userId: "c", percent: 33.333334 },
    ]);
    assert.equal(sum(out.map((s) => toStroops(s.amount))), toStroops("100.0000001"));
  });

  for (const n of PRIMES) {
    it(`uneven weights 1..${n} distribute 1 XLM with no drift`, () => {
      const weights = Array.from({ length: n }, (_, i) => i + 1);
      const shares = computeSharesAmounts(toStroops("1"), weights);
      assert.equal(sum(shares), 10_000_000n);
    });
  }

  it("totals beyond Number.MAX_SAFE_INTEGER stroops stay exact", () => {
    const total = 2n ** 62n + 7n;
    const shares = allocateEqualRemainder(total, 13);
    assert.equal(sum(shares), total);
    assert.equal(fromStroops(sum(shares)), fromStroops(total));
  });

  it("returns 7-decimal strings that round-trip through toStroops", () => {
    for (const s of splitEqual("33.3333333", people(11))) {
      assert.match(s.amount, /^\d+\.\d{7}$/);
      assert.equal(fromStroops(toStroops(s.amount)), s.amount);
    }
  });
});
