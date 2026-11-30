import { POST } from "@/app/api/verificacion/reenvios/route";
import { getPortalSesionResponse, postPortalOperacionResponse } from "@/lib/composition/portal-verificacion";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { createPortalRouteFixture, createPortalRouteRequest } from "@/tests/support/portal-rutas";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/composition/portal-verificacion", () => ({ postPortalOperacionResponse: vi.fn(), getPortalSesionResponse: vi.fn() }));
let preparado: ReturnType<typeof createPortalRouteFixture>;
beforeEach(async () => {
  preparado = createPortalRouteFixture();
  vi.mocked(postPortalOperacionResponse).mockImplementation((request, operation) => preparado.http.postOperacion(request, operation));
  vi.mocked(getPortalSesionResponse).mockImplementation((request) => preparado.http.getSesion(request));
  await preparado.exchange();
  await preparado.service.submitDocumentoForCodigo(preparado.tokenSesion(), {
    tipoDocumento: TipoDocumento.DNI,
    numeroDocumento: "12345678",
  });
});

describe("ruta real de reenvío del portal", () => {
  it("recupera el documento custodiado y solicita otro código sin recibir nuevamente el DNI", async () => {
    const respuesta = await POST(createPortalRouteRequest("reenviar", {}, { Cookie: preparado.cookie, "X-CSRF-Token": preparado.csrf }));
    expect(respuesta.status).toBe(200);
    expect(preparado.dependencies.validateDocumento).toHaveBeenLastCalledWith("12345678", "01");
    expect(preparado.dependencies.validateDocumento).toHaveBeenCalledTimes(2);
    expect(preparado.state.fila.reenviosCodigo).toBe(1);
    expect(await respuesta.json()).toMatchObject({ paso: "CODIGO" });
  });

  it("no reenvía códigos desde un origen ajeno", async () => {
    const respuesta = await POST(
      createPortalRouteRequest(
        "reenviar",
        {},
        {
          Origin: "https://ajeno.example.test",
          Cookie: preparado.cookie,
          "X-CSRF-Token": preparado.csrf,
        },
      ),
    );
    expect(respuesta.status).toBe(403);
    expect(preparado.dependencies.validateDocumento).toHaveBeenCalledTimes(1);
    expect(preparado.state.fila.reenviosCodigo).toBe(0);
  });
});
