import { POST } from "@/app/api/verificacion/codigo/route";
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

describe("ruta real de código del portal", () => {
  it("verifica el código del desafío y produce vínculo sin publicar la credencial", async () => {
    const respuesta = await POST(
      createPortalRouteRequest("codigo", { codigo: "1234" }, { Cookie: preparado.cookie, "X-CSRF-Token": preparado.csrf }),
    );
    expect(respuesta.status).toBe(200);
    expect(preparado.dependencies.verifyCodigo).toHaveBeenCalledExactlyOnceWith("desafio-ficticio", "1234");
    const vista = await respuesta.json();
    expect(vista).toMatchObject({ paso: "VINCULO", numeroWhatsappEnmascarado: "****2333" });
    expect(JSON.stringify(vista)).not.toMatch(/credencial-ficticia|12345678|desafio-ficticio/);
  });

  it("rechaza cuerpos ajenos al contrato antes de verificar el desafío", async () => {
    const respuesta = await POST(
      createPortalRouteRequest(
        "codigo",
        { codigo: "1234", waId: "ajeno" },
        {
          Cookie: preparado.cookie,
          "X-CSRF-Token": preparado.csrf,
        },
      ),
    );
    expect(respuesta.status).toBe(400);
    expect(preparado.dependencies.verifyCodigo).not.toHaveBeenCalled();
  });
});
