import { JwtExpiryStatus } from "@/lib/enums/jwt-expiry-status";
import { decodeJwtExp } from "@/lib/utils/jwt-expiry";
import { describe, expect, it, vi } from "vitest";

function jwtPayload(payload: unknown): string {
  return `header.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;
}

describe("decodeJwtExp", () => {
  it("reads a finite expiry and distinguishes a missing claim", () => {
    expect(decodeJwtExp(jwtPayload({ exp: 1_800_000_000 }))).toEqual({ status: JwtExpiryStatus.FOUND, exp: 1_800_000_000 });
    expect(decodeJwtExp(jwtPayload({}))).toEqual({ status: JwtExpiryStatus.ABSENT });
  });

  it.each(["opaque", "h.%.s", "h.e30a.s", jwtPayload(null), jwtPayload({ exp: "tomorrow" })])(
    "reports an invalid token or claim as malformed: %s",
    (token) => expect(decodeJwtExp(token)).toEqual({ status: JwtExpiryStatus.MALFORMED }),
  );

  it("propagates unexpected parsing failures instead of hiding a programming error", () => {
    const token = jwtPayload({ exp: 1_800_000_000 });
    const failure = new TypeError("unexpected parser failure");
    const parse = vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
      throw failure;
    });
    try {
      expect(() => decodeJwtExp(token)).toThrow(failure);
    } finally {
      parse.mockRestore();
    }
  });
});
