import { describe, expect, it } from "vitest";
import { OpenClawSchema } from "./zod-schema.js";

describe("telegram callback schema", () => {
  it("accepts callback direct mode configuration", () => {
    const res = OpenClawSchema.safeParse({
      channels: {
        telegram: {
          callback: {
            enabled: true,
            tapIntercept: true,
            forwardUnhandled: false,
            dedupeWindowMs: 3000,
            buttonStateMode: "mark-clicked",
          },
        },
      },
    });

    expect(res.success).toBe(true);
    if (!res.success) {
      return;
    }

    expect(res.data.channels?.telegram?.callback).toEqual({
      enabled: true,
      tapIntercept: true,
      forwardUnhandled: false,
      dedupeWindowMs: 3000,
      buttonStateMode: "mark-clicked",
    });
  });

  it("rejects invalid callback button state mode", () => {
    const res = OpenClawSchema.safeParse({
      channels: {
        telegram: {
          callback: {
            buttonStateMode: "invalid",
          },
        },
      },
    });

    expect(res.success).toBe(false);
  });
});
