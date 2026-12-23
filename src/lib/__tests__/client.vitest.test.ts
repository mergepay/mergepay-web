import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiFetch, ApiError, isApiError } from "../api/client";
import { useAuth } from "../auth-store";

describe("apiFetch client", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    useAuth.getState().clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("parses successful JSON response and prefixes base URL", async () => {
    const mockFetch = vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ success: true, data: "test" }),
    } as Response);

    const result = await apiFetch<{ success: boolean; data: string }>("/test");
    expect(result).toEqual({ success: true, data: "test" });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining("/test"),
      expect.any(Object)
    );
  });

  it("attaches auth header when token is present in store", async () => {
    useAuth
      .getState()
      .setSession("my-secret-token", { id: "u1", stellarPublicKey: "GTEST" } as never);
    const mockFetch = vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({}),
    } as Response);

    await apiFetch("/protected");
    const callArgs = mockFetch.mock.calls[0];
    const headers = callArgs[1]?.headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer my-secret-token");
  });

  it("does not attach auth header when token is absent", async () => {
    const mockFetch = vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({}),
    } as Response);

    await apiFetch("/public");
    const callArgs = mockFetch.mock.calls[0];
    const headers = callArgs[1]?.headers as Headers;
    expect(headers.get("Authorization")).toBeNull();
  });

  it("throws ApiError with status and message on 400 with JSON body", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 400,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ error: "Invalid payload", code: "BAD_REQUEST" }),
    } as Response);

    let error: ApiError | undefined;
    try {
      await apiFetch("/bad");
    } catch (e) {
      if (isApiError(e)) error = e;
    }

    expect(error).toBeDefined();
    expect(error?.status).toBe(400);
    expect(error?.message).toBe("Invalid payload");
    expect(isApiError(error)).toBe(true);
  });

  it("throws ApiError on 500 with text body", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: new Headers({ "content-type": "text/plain" }),
      text: async () => "Internal Server Error",
    } as Response);

    let error: ApiError | undefined;
    try {
      await apiFetch("/server-error");
    } catch (e) {
      if (isApiError(e)) error = e;
    }

    expect(error).toBeDefined();
    expect(error?.status).toBe(500);
    expect(error?.message).toBe("Internal Server Error");
  });

  it("throws ApiError on network rejection", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error(
      "Failed to fetch"
    ));

    let error: ApiError | undefined;
    try {
      await apiFetch("/network-fail");
    } catch (e) {
      if (isApiError(e)) error = e;
    }

    expect(error).toBeDefined();
    expect(error?.status).toBe(0);
    expect(error?.message).toBe("Failed to fetch");
  });
});
