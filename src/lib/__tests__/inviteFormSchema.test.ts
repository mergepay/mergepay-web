/** Issue #1034 — invite form validation. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_INVITE_HOURS, MAX_INVITE_USES, createInviteFormSchema } from "../validators";

const parse = (maxUses: string, expiresInHours: string) =>
  createInviteFormSchema.safeParse({ maxUses, expiresInHours });

describe("createInviteFormSchema (#1034)", () => {
  it("maps blanks to undefined (unlimited / never)", () => {
    const r = parse("", "  ");
    assert.ok(r.success);
    assert.deepEqual(r.data, { maxUses: undefined, expiresInHours: undefined });
  });

  it("accepts whole numbers in range and returns numbers", () => {
    const r = parse("5", "168");
    assert.ok(r.success);
    assert.deepEqual(r.data, { maxUses: 5, expiresInHours: 168 });
    assert.ok(parse(String(MAX_INVITE_USES), String(MAX_INVITE_HOURS)).success);
  });

  for (const bad of ["0", "-3", "1.5", "1e3", "abc", "NaN"]) {
    it(`rejects max uses ${JSON.stringify(bad)}`, () => {
      const r = parse(bad, "");
      assert.equal(r.success, false);
      if (!r.success) assert.deepEqual(r.error.issues[0].path, ["maxUses"]);
    });
  }

  it("names the limit when a value is too large", () => {
    const r = parse(String(MAX_INVITE_USES + 1), String(MAX_INVITE_HOURS + 1));
    assert.equal(r.success, false);
    if (!r.success) {
      const messages = r.error.issues.map((i) => i.message);
      assert.ok(messages.includes(`Max uses cannot exceed ${MAX_INVITE_USES}`));
      assert.ok(messages.includes(`Expiry cannot exceed ${MAX_INVITE_HOURS}`));
    }
  });

  it("reports one message per field", () => {
    const r = parse("0", "-1");
    assert.equal(r.success, false);
    if (!r.success) {
      assert.deepEqual(r.error.issues.map((i) => i.message), [
        "Max uses must be at least 1",
        "Expiry must be a whole number",
      ]);
    }
  });
});
