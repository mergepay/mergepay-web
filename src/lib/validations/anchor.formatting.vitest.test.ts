import { describe, expect, it } from "vitest";
import {
  formatAnchorMemoInput,
  formatStellarDestinationInput,
} from "./anchor";

describe("SEP-24 transfer input formatting", () => {
  it("normalises pasted Stellar addresses without changing their payload", () => {
    expect(formatStellarDestinationInput(" ga5z sejy b37j ")).toBe(
      "GA5ZSEJYB37J"
    );
  });

  it("keeps memos single-line and removes non-printable controls", () => {
    expect(formatAnchorMemoInput("rent\n\x00september\t")).toBe(
      "rent september"
    );
  });
});
