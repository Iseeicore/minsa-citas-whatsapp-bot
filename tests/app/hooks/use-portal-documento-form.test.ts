import { usePortalDocumentoForm } from "@/app/hooks/use-portal-documento-form";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hookState = vi.hoisted(() => ({ initialValues: [] as unknown[], setState: vi.fn() }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: () => [hookState.initialValues.shift(), hookState.setState],
}));

beforeEach(() => {
  vi.clearAllMocks();
  hookState.initialValues = [];
});
describe("envío del documento desde el formulario", () => {
  it.each([
    { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" },
    { tipoDocumento: TipoDocumento.CARNET_EXTRANJERIA, numeroDocumento: "123456789" },
  ])("envía el contrato público sin renombrar sus campos para $tipoDocumento", (documentoInput) => {
    hookState.initialValues = [documentoInput.tipoDocumento, documentoInput.numeroDocumento];
    const submitDocumento = vi.fn();
    usePortalDocumentoForm(false, submitDocumento).submitDocumento();
    expect(submitDocumento).toHaveBeenCalledExactlyOnceWith(documentoInput);
  });
  it.each(["", "1234567", "123456789", "ABCDEFGH"])("impide enviar el DNI inválido %j", (documentoNumber) => {
    hookState.initialValues = [TipoDocumento.DNI, documentoNumber];
    const submitDocumento = vi.fn();
    usePortalDocumentoForm(false, submitDocumento).submitDocumento();
    expect(submitDocumento).not.toHaveBeenCalled();
  });
  it("impide otro envío mientras hay una consulta activa", () => {
    hookState.initialValues = [TipoDocumento.DNI, "12345678"];
    const submitDocumento = vi.fn();
    usePortalDocumentoForm(true, submitDocumento).submitDocumento();
    expect(submitDocumento).not.toHaveBeenCalled();
  });
});
