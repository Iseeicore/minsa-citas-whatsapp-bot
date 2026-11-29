import { PORTAL_RETRY_HEADER } from "@/lib/constants/verificacion/http";
import { setVerificacionRetryAfter } from "@/lib/http/verificacion-retry";
import { describe, expect, it } from "vitest";

describe("setVerificacionRetryAfter", () => {
  it("leaves the response unchanged when no retry instant exists", () => {
    const response = new Response();
    setVerificacionRetryAfter(response, undefined, 1_500);
    expect(response.headers.has(PORTAL_RETRY_HEADER)).toBe(false);
  });

  it.each([
    { retryAt: 3_001, expected: "2" },
    { retryAt: 1_500, expected: "0" },
    { retryAt: 500, expected: "0" },
  ])("rounds the retry delay up and prevents a negative value: $retryAt", ({ retryAt, expected }) => {
    const response = new Response();
    setVerificacionRetryAfter(response, new Date(retryAt), 1_500);
    expect(response.headers.get(PORTAL_RETRY_HEADER)).toBe(expected);
  });
});
