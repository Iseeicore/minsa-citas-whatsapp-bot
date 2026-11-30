import { GET, POST } from "@/app/api/verificacion/sesion/route";
import { getPortalSesionResponse, postPortalOperacionResponse } from "@/lib/composition/portal-verificacion";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import { createPortalVerificacionErrorResponse } from "@/lib/http/portal-verificacion-response";
import { createPortalRouteFixture, createPortalRouteRequest } from "@/tests/support/portal-rutas";
import { TOKEN_INICIO_PORTAL } from "@/tests/support/portal-verificacion";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/composition/portal-verificacion", () => ({ postPortalOperacionResponse: vi.fn(), getPortalSesionResponse: vi.fn() }));
let preparado: ReturnType<typeof createPortalRouteFixture>;
beforeEach(() => {
  preparado = createPortalRouteFixture();
  vi.mocked(postPortalOperacionResponse).mockImplementation((request, operation) => preparado.http.postOperacion(request, operation));
  vi.mocked(getPortalSesionResponse).mockImplementation((request) => preparado.http.getSesion(request));
});

describe("ruta real de sesión del portal", () => {
  it("GET no consume enlaces y POST entrega cookie protegida que permite consultar", async () => {
    const previo = await GET(new Request(`https://responde.example.test/api/verificacion/sesion?v=${TOKEN_INICIO_PORTAL}`));
    expect(previo.status).toBe(401);
    expect(preparado.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
    const apertura = await POST(createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }));
    expect(apertura.status).toBe(200);
    expect(apertura.headers.get("set-cookie")).toMatch(/HttpOnly.*SameSite=strict/i);
    const consulta = await GET(
      new Request("https://responde.example.test/api/verificacion/sesion", { headers: { Cookie: preparado.cookie } }),
    );
    expect(consulta.status).toBe(200);
    expect(await consulta.json()).toMatchObject({ paso: "DOCUMENTO", csrf: preparado.csrf });
    expect(preparado.dependencies.portalStore.exchangeInicioTokenForSesionWeb).toHaveBeenCalledOnce();
  });

  it("con el flag apagado rechaza ambas operaciones antes de persistir", async () => {
    preparado.state.habilitado = false;
    const token = preparado.dependencies.generateSecureToken().token;
    expect((await POST(createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }))).status).toBe(503);
    expect(
      (
        await GET(
          new Request("https://responde.example.test/api/verificacion/sesion", { headers: { Cookie: `minsa_verificacion_web=${token}` } }),
        )
      ).status,
    ).toBe(503);
    expect(preparado.dependencies.portalStore.findSolicitudByInicioHash).not.toHaveBeenCalled();
    expect(preparado.dependencies.portalStore.findSolicitudBySesionHash).not.toHaveBeenCalled();
  });

  it("configuración ausente devuelve indisponibilidad sin detalles internos", async () => {
    vi.mocked(postPortalOperacionResponse).mockImplementation(async () =>
      createPortalVerificacionErrorResponse(
        new PortalVerificacionError(PortalVerificacionErrorCode.UNAVAILABLE),
        Date.parse("2026-11-26T20:00:00Z"),
      ),
    );
    const respuesta = await POST(createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }));
    expect(respuesta.status).toBe(503);
    expect(respuesta.headers.get("cache-control")).toContain("no-store");
    expect(await respuesta.json()).toMatchObject({ error: "SERVICE_UNAVAILABLE" });
  });
});
