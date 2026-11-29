import { usePortalCodigoForm } from "@/app/hooks/use-portal-codigo-form";
import { OTP_MAX_LENGTH } from "@/lib/constants/limits/identity";
import { PORTAL_CODIGO_INVALID_FORMAT_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ input: "", changeInput: vi.fn() }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: () => [state.input, state.changeInput],
}));

beforeEach(() => {
  state.input = "";
  vi.clearAllMocks();
});

describe("usePortalCodigoForm", () => {
  it.each(["1234", "12345678", " 1234 "])("submits only the trimmed valid codigo %j and clears it", (input) => {
    state.input = input;
    const submit = vi.fn().mockResolvedValue(undefined);
    const form = usePortalCodigoForm(false, submit, vi.fn());
    form.submitCodigoIdentidad();
    expect(submit).toHaveBeenCalledExactlyOnceWith(input.trim());
    expect(state.changeInput).toHaveBeenCalledExactlyOnceWith("");
    expect(form.maxLength).toBe(OTP_MAX_LENGTH);
    expect(form.invalidReason).toBeUndefined();
  });

  it.each(["", "123", "123456789", "ABCD"])("does not send invalid codigo %j", (input) => {
    state.input = input;
    const submit = vi.fn().mockResolvedValue(undefined);
    const form = usePortalCodigoForm(false, submit, vi.fn());
    form.submitCodigoIdentidad();
    expect(submit).not.toHaveBeenCalled();
    expect(state.changeInput).not.toHaveBeenCalled();
    expect(form.invalidReason).toBe(input ? PORTAL_CODIGO_INVALID_FORMAT_TEXT : undefined);
  });

  it("does not send or clear a codigo while loading", () => {
    state.input = "1234";
    const submit = vi.fn().mockResolvedValue(undefined);
    usePortalCodigoForm(true, submit, vi.fn()).submitCodigoIdentidad();
    expect(submit).not.toHaveBeenCalled();
    expect(state.changeInput).not.toHaveBeenCalled();
  });

  it("clears the old codigo before requesting a resend", () => {
    state.input = "1234";
    const resend = vi.fn().mockResolvedValue(undefined);
    usePortalCodigoForm(false, vi.fn(), resend).requestCodigoResend();
    expect(state.changeInput).toHaveBeenCalledExactlyOnceWith("");
    expect(resend).toHaveBeenCalledExactlyOnceWith();
  });
});
