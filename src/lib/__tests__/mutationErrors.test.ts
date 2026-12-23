import { describe, it } from "node:test";
import assert from "node:assert";
import {
  ApiRequestError,
  ApiValidationError,
  GENERIC_ERROR_MESSAGE,
  NETWORK_ERROR_MESSAGE,
} from "../errorHandler";
import {
  DECLINED_MESSAGE,
  TIMEOUT_MESSAGE,
  describeMutationError,
} from "../mutationErrors";
import { classifySettlementError } from "../stellar/transactions";

const FALLBACK = "Settlement failed. Please try again.";

describe("describeMutationError (#766)", () => {
  it("keeps the API's own message for an API error that has one", () => {
    const err = new ApiRequestError(400, "insufficient_balance", "Your balance is too low for this settlement.");
    assert.deepStrictEqual(describeMutationError(err, FALLBACK), {
      kind: "api",
      status: 400,
      message: "Your balance is too low for this settlement.",
    });
  });

  it("falls back for an API error whose body carried no message", () => {
    // parseErrorBody's default for an empty or non-JSON error body names only
    // the status, which tells the user nothing.
    assert.deepStrictEqual(describeMutationError(new ApiRequestError(500, "unknown", "Request failed (500)"), FALLBACK), {
      kind: "api",
      status: 500,
      message: FALLBACK,
    });
    assert.strictEqual(describeMutationError(new ApiRequestError(422, "unknown", "  "), FALLBACK).message, FALLBACK);
  });

  it("uses the generic message when no fallback is given", () => {
    assert.strictEqual(describeMutationError(new ApiRequestError(503, "unknown", "Request failed (503)")).message, GENERIC_ERROR_MESSAGE);
  });

  it("reports a request that never reached the server as a network failure", () => {
    assert.deepStrictEqual(describeMutationError(new ApiRequestError(0, "network_error", NETWORK_ERROR_MESSAGE), FALLBACK), {
      kind: "network",
      status: 0,
      message: NETWORK_ERROR_MESSAGE,
    });
  });

  it("reports a raw fetch rejection as a network failure, whatever the browser calls it", () => {
    for (const text of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) {
      assert.deepStrictEqual(describeMutationError(new TypeError(text), FALLBACK), { kind: "network", message: NETWORK_ERROR_MESSAGE }, text);
    }
  });

  it("reports a client timeout as a network failure", () => {
    const timeout = Object.assign(new Error("Request timed out"), { name: "ApiTimeoutError" });
    assert.deepStrictEqual(describeMutationError(timeout, FALLBACK), { kind: "network", message: TIMEOUT_MESSAGE });
  });

  it("reports a declined wallet signature as declined, not as a failure", () => {
    const declined = Object.assign(new Error("User declined access"), { code: "user_rejected" });
    assert.deepStrictEqual(describeMutationError(declined, FALLBACK), { kind: "declined", message: DECLINED_MESSAGE });
  });

  it("stays silent for an intentional abort", () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    assert.deepStrictEqual(describeMutationError(abort, FALLBACK), { kind: "aborted", message: "" });
  });

  it("treats a response that failed schema validation as an API problem", () => {
    const view = describeMutationError(new ApiValidationError(), FALLBACK);
    assert.strictEqual(view.kind, "api");
    assert.strictEqual(view.message, "Received an unexpected response from the server.");
  });

  it("shows a plain error's own message and falls back for anything without one", () => {
    assert.deepStrictEqual(describeMutationError(new Error("Wallet is locked"), FALLBACK), { kind: "unknown", message: "Wallet is locked" });
    assert.deepStrictEqual(describeMutationError(new Error(""), FALLBACK), { kind: "unknown", message: FALLBACK });
    assert.deepStrictEqual(describeMutationError("boom", FALLBACK), { kind: "unknown", message: FALLBACK });
    assert.deepStrictEqual(describeMutationError(undefined, FALLBACK), { kind: "unknown", message: FALLBACK });
  });
});

describe("classifySettlementError uses the normalized API message (#766)", () => {
  it("keeps an API reason and replaces a status-only one", () => {
    assert.strictEqual(
      classifySettlementError(new ApiRequestError(409, "duplicate", "This settlement was already submitted.")).message,
      "This settlement was already submitted."
    );
    assert.strictEqual(
      classifySettlementError(new ApiRequestError(500, "unknown", "Request failed (500)")).message,
      "Something went wrong. Please try again."
    );
  });

  it("still reports a request that never reached the server as a network error", () => {
    assert.strictEqual(classifySettlementError(new ApiRequestError(0, "network_error", NETWORK_ERROR_MESSAGE)).kind, "network");
  });
});
