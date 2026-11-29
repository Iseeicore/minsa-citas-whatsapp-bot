import { POST } from "@/app/api/verificacion/cancelaciones/route";
import { getPortalSesionResponse, postPortalOperacionResponse } from "@/lib/composition/portal-verificacion";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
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

describe("ruta real de cancelación del portal", () => {
  it("cancela la solicitud original y elimina su cookie después de persistir", async () => {
    const respuesta = await POST(createPortalRouteRequest("cancelar", {}, { Cookie: preparado.cookie, "X-CSRF-Token": preparado.csrf }));
    expect(respuesta.status).toBe(200);
    expect(preparado.state.fila.estado).toBe(EstadoSolicitudVerificacion.CANCELADA);
    expect(respuesta.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await respuesta.json()).toMatchObject({ paso: "FINALIZADA" });
  });

  it("sin CSRF no cancela ni elimina la cookie legítima", async () => {
    const respuesta = await POST(createPortalRouteRequest("cancelar", {}, { Cookie: preparado.cookie }));
    expect(respuesta.status).toBe(403);
    expect(preparado.state.fila.estado).toBe(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO);
    expect(respuesta.headers.has("set-cookie")).toBe(false);
  });
});
