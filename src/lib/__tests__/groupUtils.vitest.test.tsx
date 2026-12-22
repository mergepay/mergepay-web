import { describe, expect, it } from "vitest";
import {
  adminCount,
  canManageMembers,
  describeOutstanding,
  isLastAdmin,
  memberOutstanding,
  memberRole,
  withMemberRole,
  type GroupRoster,
} from "@/lib/group-utils";
import { GroupDetailSchema } from "@/lib/schemas";
import type { Expense, MemberBalance, Role } from "@/lib/types";

const KEY = { alice: "GALICE", bob: "GBOB", carol: "GCAROL" };

function roster(...members: Array<[id: string, key: string, role: Role | undefined]>): GroupRoster {
  return {
    members: members.map(([id, key, role]) => ({
      id,
      userId: `u-${id}`,
      role,
      user: { id: `u-${id}`, displayName: id, stellarPublicKey: key, avatarUrl: null, createdAt: "2026-01-01T00:00:00.000Z" },
    })),
  };
}

const empty: GroupRoster = { members: [] };

describe("canManageMembers (#778)", () => {
  const group = roster(["alice", KEY.alice, "admin"], ["bob", KEY.bob, "member"], ["carol", KEY.carol, "viewer"]);

  it("lets an admin manage members", () => {
    expect(canManageMembers(group, KEY.alice)).toBe(true);
  });

  it("refuses a member, a viewer, an outsider and a missing key", () => {
    expect(canManageMembers(group, KEY.bob)).toBe(false);
    expect(canManageMembers(group, KEY.carol)).toBe(false);
    expect(canManageMembers(group, "GSOMEONEELSE")).toBe(false);
    expect(canManageMembers(group, null)).toBe(false);
    expect(canManageMembers(group, undefined)).toBe(false);
  });

  it("refuses everyone in an empty group", () => {
    expect(canManageMembers(empty, KEY.alice)).toBe(false);
  });

  it("treats a member whose payload has no role as a plain member", () => {
    expect(canManageMembers(roster(["alice", KEY.alice, undefined]), KEY.alice)).toBe(false);
  });
});

describe("isLastAdmin (#778)", () => {
  it("is true for the only admin", () => {
    const group = roster(["alice", KEY.alice, "admin"], ["bob", KEY.bob, "member"]);
    expect(isLastAdmin(group, "alice")).toBe(true);
  });

  it("is false for either admin when there are several", () => {
    const group = roster(["alice", KEY.alice, "admin"], ["bob", KEY.bob, "admin"], ["carol", KEY.carol, "member"]);
    expect(adminCount(group)).toBe(2);
    expect(isLastAdmin(group, "alice")).toBe(false);
    expect(isLastAdmin(group, "bob")).toBe(false);
  });

  it("is false for a non-admin, an unknown member and an empty group", () => {
    const group = roster(["alice", KEY.alice, "admin"], ["bob", KEY.bob, "member"]);
    expect(isLastAdmin(group, "bob")).toBe(false);
    expect(isLastAdmin(group, "nobody")).toBe(false);
    expect(isLastAdmin(empty, "alice")).toBe(false);
  });
});

describe("memberOutstanding (#778)", () => {
  const balance = (userId: string, net: string, assetCode = "XLM") =>
    ({ userId, net, assetCode, user: {} }) as unknown as MemberBalance;
  const expense = (id: string, payerUserId: string, shares: Array<[string, "pending" | "settling" | "settled"]>) =>
    ({ id, payerUserId, shares: shares.map(([userId, status]) => ({ userId, status })) }) as unknown as Expense;

  it("reports what a member owes and is owed, per asset, without float parsing", () => {
    const out = memberOutstanding(
      "u-bob",
      [balance("u-bob", "-5.5000000"), balance("u-bob", "20", "USDC"), balance("u-alice", "5.5000000")],
      []
    );
    expect(out.amounts).toEqual([
      { assetCode: "XLM", amount: "5.5", direction: "owes" },
      { assetCode: "USDC", amount: "20", direction: "owed" },
    ]);
    expect(out.hasOutstanding).toBe(true);
  });

  it("counts open expenses the member owes on or is owed on as payer, and skips settled ones", () => {
    const expenses = [
      expense("owes", "u-alice", [["u-alice", "pending"], ["u-bob", "pending"]]),
      expense("owed", "u-bob", [["u-bob", "pending"], ["u-carol", "settling"]]),
      expense("settled", "u-alice", [["u-bob", "settled"]]),
      expense("own-share-only", "u-bob", [["u-bob", "pending"]]),
      expense("not-involved", "u-alice", [["u-carol", "pending"]]),
    ];
    expect(memberOutstanding("u-bob", [], expenses).openExpenseCount).toBe(2);
  });

  it("reports nothing for a settled-up member, zero balances included", () => {
    const out = memberOutstanding("u-bob", [balance("u-bob", "0.0000000"), balance("u-bob", "-0")], []);
    expect(out).toEqual({ amounts: [], openExpenseCount: 0, hasOutstanding: false });
    expect(describeOutstanding("Bob", out)).toBeNull();
  });

  it("handles data that has not loaded yet", () => {
    expect(memberOutstanding("u-bob", undefined, undefined).hasOutstanding).toBe(false);
  });

  it("describes the outstanding state in one sentence", () => {
    expect(
      describeOutstanding("Bob", { amounts: [{ assetCode: "XLM", amount: "5.5", direction: "owes" }], openExpenseCount: 3, hasOutstanding: true })
    ).toBe("Bob still owes 5.5 XLM and is involved in 3 open expenses.");
    expect(describeOutstanding("Bob", { amounts: [], openExpenseCount: 1, hasOutstanding: true })).toBe(
      "Bob is involved in 1 open expense."
    );
  });
});

describe("roles on the wire (#778)", () => {
  it("defaults a member without a role to member, and keeps an explicit one", () => {
    expect(memberRole({})).toBe("member");
    expect(memberRole({ role: null })).toBe("member");
    expect(memberRole({ role: "admin" })).toBe("admin");
  });

  it("parses an older group payload whose members carry no role", () => {
    const user = { id: "u1", displayName: "Ada", stellarPublicKey: KEY.alice, avatarUrl: null, createdAt: "2026-01-01T00:00:00.000Z" };
    const parsed = GroupDetailSchema.safeParse({
      group: {
        id: "g1", name: "Trip", description: null, createdByUserId: "u1", treasuryEnabled: false,
        treasuryAccountPublicKey: null, treasuryRequiredSigners: null, archived: false, createdAt: "2026-01-01T00:00:00.000Z",
      },
      members: [{ id: "m1", groupId: "g1", userId: "u1", joinedAt: "2026-01-01T00:00:00.000Z", user }],
      yourRole: "member",
    });
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    expect(parsed.data?.members[0].role).toBe("member");
  });

  it("replaces one member's role without touching the input", () => {
    const group = roster(["alice", KEY.alice, "admin"], ["bob", KEY.bob, "member"]);
    const next = withMemberRole(group, "bob", "admin");
    expect(next.members.map((m) => m.role)).toEqual(["admin", "admin"]);
    expect(group.members.map((m) => m.role)).toEqual(["admin", "member"]);
  });
});
