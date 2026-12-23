import { renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useStellarAsset } from "../useStellarAsset";
import * as horizonLib from "@/lib/stellar/horizon";

vi.mock("@/lib/stellar/horizon", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/stellar/horizon")>();
  return {
    ...actual,
    fetchStellarAssetMetadata: vi.fn(),
  };
});

const fetchMetadataMock = vi.mocked(horizonLib.fetchStellarAssetMetadata);

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  Wrapper.displayName = "QueryClientWrapper";
  return Wrapper;
}

describe("useStellarAsset React Query hook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("triggers only one fetch when two consumers mount rapidly", async () => {
    fetchMetadataMock.mockResolvedValue({
      assetCode: "USDC",
      assetIssuer: "ISSUER123",
      network: "testnet",
      isNative: false,
      exists: true,
    });

    const wrapper = createWrapper();

    const { result: result1 } = renderHook(() => useStellarAsset("USDC", "ISSUER123"), {
      wrapper,
    });
    const { result: result2 } = renderHook(() => useStellarAsset("USDC", "ISSUER123"), {
      wrapper,
    });

    await waitFor(() => {
      expect(result1.current.isSuccess).toBe(true);
      expect(result2.current.isSuccess).toBe(true);
    });

    expect(fetchMetadataMock).toHaveBeenCalledTimes(1);
    expect(result1.current.data?.assetCode).toBe("USDC");
    expect(result2.current.data?.assetCode).toBe("USDC");
  });
});
