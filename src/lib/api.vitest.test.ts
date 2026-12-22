import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiRequestError, resetSessionExpired } from "./api";

describe("API error mapping", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetSessionExpired();
  });

  it("extracts code, message, and status from the nested error shape", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: "SETTLEMENT_FAILED", message: "The transaction was rejected" } }),
          { status: 422, headers: { "Content-Type": "application/json" } }
        )
      )
    );

    await expect(api.getExpense("expense-1")).rejects.toMatchObject({
      code: "SETTLEMENT_FAILED",
      message: "The transaction was rejected",
      status: 422,
    });
    await expect(api.getExpense("expense-1")).rejects.toBeInstanceOf(ApiRequestError);
  });

  it("uses safe defaults for malformed error bodies", async () => {
    // A 500 is transient, so this GET is retried with backoff before it
    // fails (#791); fake timers skip the 1s/2s/4s waits.
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => new Response("not-json", { status: 500 }))
    );

    const failed = expect(api.getExpense("expense-1")).rejects.toMatchObject({
      code: "unknown",
      message: "Request failed (500)",
      status: 500,
    });
    await vi.runAllTimersAsync();
    await failed;
    vi.useRealTimers();
  });
});

describe("API client retries (#791)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetSessionExpired();
  });

  const json = (status: number, body: unknown = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("retries a GET through transient 5xx responses and returns the eventual success", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => json(503))
      .mockImplementationOnce(async () => json(502))
      .mockImplementation(async () => json(200, { groups: [] }));
    vi.stubGlobal("fetch", fetchMock);

    // Settle into a value immediately, so no rejection can go unobserved
    // while the fake timers run.
    const result = api.listGroups().then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ value: { groups: [] } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.every(([url]) => url === "/api/groups")).toBe(true);
  });

  it("fails a 4xx at once, without retrying", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json(404, { error: "Group not found", code: "not_found" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(api.listGroups()).rejects.toMatchObject({ status: 404, message: "Group not found" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never re-sends a write, even on a transient status", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json(503, { error: "Service unavailable" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      api.createSettlement("g1", { toUserId: "u2", amount: "5", assetCode: "XLM" } as never)
    ).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("after every retry fails, warns once and stops React Query from retrying again", async () => {
    vi.useFakeTimers();
    const { toast } = await import("sonner");
    const warn = vi.spyOn(toast, "warning");
    const fetchMock = vi.fn().mockImplementation(async () => json(500, { error: "Internal error" }));
    vi.stubGlobal("fetch", fetchMock);

    const failed = api.listGroups().catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const error = await failed;

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(error).toBeInstanceOf(ApiRequestError);
    const { isRetriesExhausted } = await import("./fetchWithRetry");
    expect(isRetriesExhausted(error)).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      "Couldn't reach Mergepay",
      expect.objectContaining({ id: "persistent-failure-mergepay", description: expect.stringContaining("4 times") })
    );

    const { queryRetry } = await import("./queryClient");
    expect(queryRetry(0, error)).toBe(false);
    // The same transient failure without the mark is still retried there.
    expect(queryRetry(0, new ApiRequestError(500, "unknown", "Internal error"))).toBe(true);
  });
});
