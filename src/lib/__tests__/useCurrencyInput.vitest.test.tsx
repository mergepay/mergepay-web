import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useCurrencyInput } from "../../hooks/useCurrencyInput";

describe("useCurrencyInput (#1047)", () => {
  it("exposes mobile decimal keyboard props and validates precision", () => {
    const { result } = renderHook(() => useCurrencyInput({ assetCode: "USDC" }));
    expect(result.current.inputProps.inputMode).toBe("decimal");

    act(() => {
      result.current.onChange("12,50");
    });
    expect(result.current.value).toBe("12.50");
    expect(result.current.error).toBeNull();
    expect(result.current.isValid).toBe(true);

    act(() => {
      result.current.onChange("0");
    });
    expect(result.current.error).toMatch(/greater than zero/i);
    expect(result.current.inputProps["aria-invalid"]).toBe(true);
  });
});
