import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FREIGHTER_INSTALL_URL,
  classifyWalletError,
  getWalletErrorGuidance,
  mapWalletConnectionError,
} from "../stellar/walletErrors";
import { NETWORK_PASSPHRASES } from "../constants";

describe("mapWalletConnectionError (#771)", () => {
  it("maps a missing extension / NotFoundError to install guidance", () => {
    const error = Object.assign(new Error("The requested resource was not found"), {
      name: "NotFoundError",
    });
    const mapped = mapWalletConnectionError(error);

    assert.equal(mapped.code, "not_installed");
    assert.match(mapped.message, /Freighter/i);
    assert.match(mapped.guidance ?? "", /install/i);
    assert.equal(mapped.action, "install");
    assert.equal(mapped.actionLabel, "Install Freighter");
    assert.equal(mapped.installUrl, FREIGHTER_INSTALL_URL);
    assert.equal(mapped.recoverable, false);
  });

  it("maps a locked wallet to an unlock action", () => {
    const mapped = mapWalletConnectionError(
      Object.assign(new Error("Freighter wallet is locked"), {
        name: "WalletLockedError",
      })
    );

    assert.equal(mapped.code, "locked");
    assert.match(mapped.guidance ?? "", /unlock freighter/i);
    assert.equal(mapped.action, "unlock");
    assert.equal(mapped.actionLabel, "Unlock Freighter");
    assert.equal(mapped.recoverable, true);
  });

  it("maps a rejected request to retry guidance", () => {
    const mapped = mapWalletConnectionError(new Error("User denied access"));

    assert.equal(mapped.code, "user_rejected");
    assert.match(mapped.guidance ?? "", /try again/i);
    assert.equal(mapped.action, "retry");
    assert.equal(mapped.actionLabel, "Try again");
    assert.equal(mapped.recoverable, true);
  });

  it("maps wrong network using the expected network context", () => {
    const mapped = mapWalletConnectionError(
      {
        name: "NetworkMismatchError",
        walletNetwork: "Stellar Mainnet",
        expectedNetwork: "Stellar Testnet",
      },
      { expectedNetwork: "testnet" }
    );

    assert.equal(mapped.code, "network_mismatch");
    assert.equal(mapped.action, "switch_network");
    assert.equal(mapped.actionLabel, "Switch network");
    assert.equal(mapped.walletNetwork, "Stellar Mainnet");
    assert.equal(mapped.expectedNetwork, "Stellar Testnet");
    assert.match(mapped.guidance ?? "", /switch the network to Stellar Testnet/i);
  });

  it("detects a passphrase mismatch against the configured deployment", () => {
    const mapped = mapWalletConnectionError(
      new Error("Your wallet is connected"),
      {
        expectedNetwork: "public",
        walletNetworkPassphrase: NETWORK_PASSPHRASES.testnet,
      }
    );

    assert.equal(mapped.code, "network_mismatch");
    assert.equal(mapped.walletNetwork, "Stellar Testnet");
    assert.equal(mapped.expectedNetwork, "Stellar Mainnet");
  });

  it("maps timeouts, network errors, disconnects and unknown failures distinctly", () => {
    assert.equal(
      mapWalletConnectionError(new Error("Freighter request timed out")).code,
      "timeout"
    );
    assert.equal(
      mapWalletConnectionError(new Error("Failed to fetch")).code,
      "network"
    );
    assert.equal(
      mapWalletConnectionError(new Error("Wallet not connected")).code,
      "disconnected"
    );
    const unknown = mapWalletConnectionError(new Error("Unexpected provider failure"));
    assert.equal(unknown.code, "unknown");
    assert.doesNotMatch(unknown.message, /Unexpected provider failure/);
  });

  it("exposes aliases for callers that prefer guidance naming", () => {
    const error = new Error("Please unlock Freighter");
    assert.deepEqual(classifyWalletError(error), getWalletErrorGuidance(error));
  });
});
