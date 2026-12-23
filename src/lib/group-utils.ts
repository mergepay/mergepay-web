/**
 * Member-management rules for a group (#778), as pure functions so the
 * permission and safety checks are unit-testable and shared by every
 * component that offers member actions.
 *
 * The API enforces permissions itself; these rules decide what the UI offers
 * and what it refuses before a request is sent. In particular they keep a
 * destructive action from leaving a group in a broken state: a group must
 * always keep at least one admin, and removing someone who still owes or is
 * owed money is something to confirm knowingly, not by accident.
 */

import type { Expense, GroupMember, MemberBalance, Role } from "./types";

/** Anything with a member roster: a `GroupDetail`, or a test fixture. */
export interface GroupRoster {
  members: Array<Pick<GroupMember, "id" | "userId" | "role" | "user">>;
}

/**
 * A member's role. Older API payloads predate roles and omit the field; such
 * a member is an ordinary member, never an admin, so permissions fail closed.
 */
export function memberRole(member: { role?: Role | null }): Role {
  return member.role ?? "member";
}

/** How many admins the group has. */
export function adminCount(group: GroupRoster): number {
  return group.members.filter((m) => memberRole(m) === "admin").length;
}

/**
 * Whether the wallet `publicKey` belongs to an admin of the group, i.e.
 * whether its holder may invite, remove members and change roles. False for
 * an unknown key, a missing key and an empty group.
 */
export function canManageMembers(group: GroupRoster, publicKey: string | null | undefined): boolean {
  if (!publicKey) return false;
  const viewer = group.members.find((m) => m.user.stellarPublicKey === publicKey);
  return viewer !== undefined && memberRole(viewer) === "admin";
}

/**
 * Whether `memberId` is the group's only admin, so removing or demoting them
 * (or them leaving) would leave nobody able to manage the group.
 */
export function isLastAdmin(group: GroupRoster, memberId: string): boolean {
  const member = group.members.find((m) => m.id === memberId);
  return member !== undefined && memberRole(member) === "admin" && adminCount(group) === 1;
}

/** One asset a member still owes (`owes`) or is owed (`owed`). */
export interface OutstandingAmount {
  assetCode: string;
  /** Unsigned decimal string, as the API sent it. */
  amount: string;
  direction: "owes" | "owed";
}

export interface MemberOutstanding {
  amounts: OutstandingAmount[];
  /** Expenses with an unsettled share that the member owes or is owed. */
  openExpenseCount: number;
  hasOutstanding: boolean;
}

/** True for a decimal string with any non-zero digit. Exact: no float parsing of money. */
function isNonZeroDecimal(value: string): boolean {
  return /[1-9]/.test(value);
}

/** Drop the sign and any insignificant trailing zeros: "-5.5000000" -> "5.5". */
function unsignedDecimal(value: string): string {
  const unsigned = value.trim().replace(/^[-+]/, "");
  return unsigned.includes(".") ? unsigned.replace(/0+$/, "").replace(/\.$/, "") : unsigned;
}

/**
 * What a member still has open in the group: a non-zero balance in any asset,
 * and the expenses where a share involving them is not settled yet, either
 * one they owe or one owed to them as the payer.
 */
export function memberOutstanding(
  userId: string,
  balances: MemberBalance[] | undefined,
  expenses: Expense[] | undefined
): MemberOutstanding {
  const amounts: OutstandingAmount[] = (balances ?? [])
    .filter((row) => row.userId === userId && isNonZeroDecimal(row.net))
    .map((row) => ({
      assetCode: row.assetCode,
      amount: unsignedDecimal(row.net),
      direction: row.net.trim().startsWith("-") ? "owes" : "owed",
    }));

  const openExpenseCount = (expenses ?? []).filter((expense) =>
    expense.shares.some(
      (share) =>
        share.status !== "settled" &&
        share.userId !== expense.payerUserId &&
        (share.userId === userId || expense.payerUserId === userId)
    )
  ).length;

  return { amounts, openExpenseCount, hasOutstanding: amounts.length > 0 || openExpenseCount > 0 };
}

/** One sentence for a removal confirmation, or null when nothing is outstanding. */
export function describeOutstanding(name: string, outstanding: MemberOutstanding): string | null {
  if (!outstanding.hasOutstanding) return null;
  const parts: string[] = [];
  if (outstanding.amounts.length > 0) {
    const balance = outstanding.amounts
      .map((a) => `${a.direction === "owes" ? "owes" : "is owed"} ${a.amount} ${a.assetCode}`)
      .join(", ");
    parts.push(`${name} still ${balance}`);
  }
  if (outstanding.openExpenseCount > 0) {
    const n = outstanding.openExpenseCount;
    parts.push(`${parts.length > 0 ? "and is" : `${name} is`} involved in ${n} open expense${n === 1 ? "" : "s"}`);
  }
  return `${parts.join(" ")}.`;
}

/** The group detail with one member's role replaced, for an optimistic update. */
export function withMemberRole<T extends GroupRoster>(group: T, memberId: string, role: Role): T {
  return {
    ...group,
    members: group.members.map((m) => (m.id === memberId ? { ...m, role } : m)),
  };
}
