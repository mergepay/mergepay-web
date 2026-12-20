import { describe, expect, it } from "vitest";
import { createGroupFormSchema } from "../validators";

describe("createGroupFormSchema (#1006)", () => {
  it("trims whitespace and accepts valid unicode group names", () => {
    const parsed = createGroupFormSchema.safeParse({
      name: "  Tokyo Trip 🇯🇵  ",
      description: "  Shared expenses  ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.name).toBe("Tokyo Trip 🇯🇵");
      expect(parsed.data.description).toBe("Shared expenses");
    }
  });

  it("rejects empty or whitespace-only names and overly long descriptions", () => {
    expect(createGroupFormSchema.safeParse({ name: "   ", description: "" }).success).toBe(false);
    expect(
      createGroupFormSchema.safeParse({
        name: "Valid Group",
        description: "a".repeat(1000),
      }).success
    ).toBe(false);
  });
});
