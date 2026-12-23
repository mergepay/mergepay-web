import { describe, it, expect, vi, beforeEach } from "vitest";
import { tryReconnectLastWallet } from "../wallet/reconnect";
import * as stellarLib from "@/lib/stellar";

vi.mock("@/lib/stellar", () => ({
  isFreighterAvailable: vi.fn(),
  getAddress: vi.fn(),
}));

describe("tryReconnectLastWallet", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null if no persisted address is provided", async () => {
    const result = await tryReconnectLastWallet(null);
    expect(result).toBeNull();
  });

  it("returns null if Freighter is not available", async () => {
    vi.mocked(stellarLib.isFreighterAvailable).mockResolvedValue(false);
    const result = await tryReconnectLastWallet("G12345");
    expect(result).toBeNull();
  });

  it("returns address if current public key matches persisted address", async () => {
    vi.mocked(stellarLib.isFreighterAvailable).mockResolvedValue(true);
    vi.mocked(stellarLib.getAddress).mockResolvedValue({ address: "G12345" });
    const result = await tryReconnectLastWallet("G12345");
    expect(result).toBe("G12345");
  });

  it("returns null if current public key differs from persisted address", async () => {
    vi.mocked(stellarLib.isFreighterAvailable).mockResolvedValue(true);
    vi.mocked(stellarLib.getAddress).mockResolvedValue({ address: "G99999" });
    const result = await tryReconnectLastWallet("G12345");
    expect(result).toBeNull();
  });
});
