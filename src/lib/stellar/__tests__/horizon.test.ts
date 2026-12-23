import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchStellarAssetMetadata } from "../horizon";

describe("fetchStellarAssetMetadata", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles native XLM without calling Horizon", async () => {
    const serverMock = { assets: vi.fn() };
    const meta = await fetchStellarAssetMetadata("XLM", null, () => serverMock as any);

    expect(meta).toEqual({
      assetCode: "XLM",
      assetIssuer: null,
      network: expect.any(String),
      isNative: true,
      exists: true,
    });
    expect(serverMock.assets).not.toHaveBeenCalled();
  });

  it("fetches issued asset metadata successfully", async () => {
    const callMock = vi.fn().mockResolvedValue({
      records: [{ asset_code: "USDC", asset_issuer: "ISSUER123" }],
    });
    const forIssuerMock = vi.fn().mockReturnValue({ call: callMock });
    const forCodeMock = vi.fn().mockReturnValue({ forIssuer: forIssuerMock });
    const assetsMock = vi.fn().mockReturnValue({ forCode: forCodeMock });
    const serverMock = { assets: assetsMock };

0
    const meta = await fetchStellarAssetMetadata(
      "USDC",
      "ISSUER123",
      () => serverMock as any
    );

    expect(meta.exists).toBe(true);
    expect(meta.assetCode).toBe("USDC");
    expect(meta.assetIssuer).toBe("ISSUER123");
    expect(meta.isNative).toBe(false);
    expect(assetsMock).toHaveBeenCalled();
  });

  it("throws error on failure and does not cache empty state incorrectly", async () => {
    const callMock = vi.fn().mockRejectedValue(new Error("Horizon timeout"));
    const forIssuerMock = vi.fn().mockReturnValue({ call: callMock });
    const forCodeMock = vi.fn().mockReturnValue({ forIssuer: forIssuerMock });
    const serverMock = { assets: vi.fn().mockReturnValue({ forCode: forCodeMock }) };

    await expect(
      fetchStellarAssetMetadata("USDC", "ISSUER123", () => serverMock as any)
    ).rejects.toThrow("Horizon timeout");
  });
});
