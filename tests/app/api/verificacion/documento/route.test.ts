import { POST } from "@/app/api/verificacion/documento/route";
import { getPortalSesionResponse, postPortalOperacionResponse } from "@/lib/composition/portal-verificacion";
import { createPortalRouteFixture, createPortalRouteRequest } from "@/tests/support/portal-rutas";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/composition/portal-verificacion", () => ({ postPortalOperacionResponse: vi.fn(), getPortalSesionResponse: vi.fn() }));
let preparado: ReturnType<typeof createPortalRouteFixture>;
beforeEach(async () => {
  preparado = createPortalRouteFixture();
  vi.mocked(postPortalOperacionResponse).mockImplementation((request, operation) => preparado.http.postOperacion(request, operation));
  vi.mocked(getPortalSesionResponse).mockImplementation((request) => preparado.http.getSesion(request));
  await preparado.exchange();
});

describe("ruta real de documento del portal", () => {
  it("entrega el documento al puerto correcto y devuelve únicamente el paso de código", async () => {
    const respuesta = await POST(
      createPortalRouteRequest(
        "documento",
        { tipoDocumento: "01", numeroDocumento: "12345678" },
        {
          Cookie: preparado.cookie,
          "X-CSRF-Token": preparado.csrf,
        },
      ),
    );
    expect(respuesta.status).toBe(200);
    expect(preparado.dependencies.validateDocumento).toHaveBeenCalledExactlyOnceWith("12345678", "01");
    const vista = await respuesta.json();
    expect(vista.paso).toBe("CODIGO");
    expect(JSON.stringify(vista)).not.toMatch(/12345678|desafio-ficticio/);
  });

  it("exige CSRF antes de consultar MINSA y respeta el flag apagado", async () => {
    const cuerpo = { tipoDocumento: "01", numeroDocumento: "12345678" };
    expect((await POST(createPortalRouteRequest("documento", cuerpo, { Cookie: preparado.cookie }))).status).toBe(403);
    preparado.state.habilitado = false;
    expect(
      (await POST(createPortalRouteRequest("documento", cuerpo, { Cookie: preparado.cookie, "X-CSRF-Token": preparado.csrf }))).status,
    ).toBe(503);
    expect(preparado.dependencies.validateDocumento).not.toHaveBeenCalled();
  });
});
