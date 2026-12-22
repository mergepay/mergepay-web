import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { ApiRequestError } from "@/lib/errorHandler";
import { qk, useUpdateMemberRole } from "@/lib/queries";
import type { GroupDetail, Role } from "@/lib/types";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, updateMemberRole: vi.fn(), getGroup: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const detail = {
  group: { id: "g1", name: "Trip" },
  members: [
    { id: "m1", userId: "u1", role: "admin", user: { displayName: "Me" } },
    { id: "m2", userId: "u2", role: "member", user: { displayName: "Ada" } },
  ],
  yourRole: "admin",
} as unknown as GroupDetail;

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(qk.group("g1"), detail);
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  Wrapper.displayName = "QueryWrapper";
  const { result } = renderHook(() => useUpdateMemberRole("g1"), { wrapper: Wrapper });
  const roleOf = (memberId: string): Role | undefined =>
    client.getQueryData<GroupDetail>(qk.group("g1"))?.members.find((m) => m.id === memberId)?.role;
  return { result, roleOf };
}

describe("useUpdateMemberRole optimistic update (#778)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getGroup).mockResolvedValue(detail);
  });

  it("shows the new role at once and rolls back with a toast when the API refuses", async () => {
    let reject!: (e: unknown) => void;
    vi.mocked(api.updateMemberRole).mockReturnValue(new Promise((_, r) => { reject = r; }) as never);
    const { result, roleOf } = setup();

    act(() => result.current.mutate({ memberId: "m2", role: "admin" }));
    await waitFor(() => expect(roleOf("m2")).toBe("admin"));

    await act(async () => reject(new ApiRequestError(403, "forbidden", "Only admins can change roles.")));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(roleOf("m2")).toBe("member");
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith("Couldn't change the role", {
      description: "Only admins can change roles. The previous role has been restored.",
    });
  });

  it("keeps the new role when the API accepts it", async () => {
    vi.mocked(api.updateMemberRole).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.getGroup).mockResolvedValue({
      ...detail,
      members: detail.members.map((m) => (m.id === "m2" ? { ...m, role: "admin" as Role } : m)),
    });
    const { result, roleOf } = setup();

    await act(async () => {
      await result.current.mutateAsync({ memberId: "m2", role: "admin" });
    });
    expect(roleOf("m2")).toBe("admin");
    expect(toast.error).not.toHaveBeenCalled();
  });
});
