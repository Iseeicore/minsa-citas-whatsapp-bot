import { findVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { getPortalSesionResponse, postPortalOperacionResponse } from "@/lib/composition/portal-verificacion";
import { getPortalVerificacionConfig } from "@/lib/config/verificacion-web";
import { prisma } from "@/lib/db/prisma";
import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { PortalVerificacionOperation as Operation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import { validateUser, verifyCode } from "@/lib/integrations/minsa/identity";
import { createPrismaPortalVerificacionStore } from "@/lib/verificacion/portal-verificacion-store";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createPortalRouteRequest } from "@/tests/support/portal-rutas";
import { createPortalFixture, TOKEN_INICIO_PORTAL } from "@/tests/support/portal-verificacion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stubs = vi.hoisted(() => ({ reserve: vi.fn(), findUsuario: vi.fn() }));
vi.mock("@/lib/config/verificacion-web", () => ({ getPortalVerificacionConfig: vi.fn() }));
vi.mock("@/lib/composition/verificacion-crypto", () => ({ findVerificacionCryptoProvider: vi.fn() }));
vi.mock("@/lib/verificacion/solicitud-verificacion-store", () => ({ createPrismaSolicitudVerificacionStore: vi.fn() }));
vi.mock("@/lib/verificacion/portal-verificacion-store", () => ({ createPrismaPortalVerificacionStore: vi.fn() }));
vi.mock("@/lib/verificacion/limite-verificacion-store", () => ({
  createPrismaLimiteVerificacionStore: () => ({ reserveVerificacionAttempt: stubs.reserve }),
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: { usuario: { findUnique: stubs.findUsuario } } }));
vi.mock("@/lib/integrations/minsa/identity", () => ({ validateUser: vi.fn(), verifyCode: vi.fn() }));

let fixture: ReturnType<typeof createPortalFixture>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-26T20:00:00Z"));
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("DATABASE_ENABLED", "true");
  fixture = createPortalFixture();
  vi.mocked(getPortalVerificacionConfig).mockReset().mockReturnValue(fixture.dependencies.config);
  vi.mocked(findVerificacionCryptoProvider).mockReset().mockReturnValue(fixture.crypto);
  vi.mocked(createPrismaSolicitudVerificacionStore).mockReset().mockReturnValue(fixture.dependencies.solicitudStore);
  vi.mocked(createPrismaPortalVerificacionStore).mockReset().mockReturnValue(fixture.dependencies.portalStore);
  vi.mocked(validateUser).mockReset().mockResolvedValue({ status: ValidateUserStatus.VALID, twofaId: "desafio-ficticio" });
  vi.mocked(verifyCode).mockReset().mockResolvedValue({ status: VerifyCodeStatus.VERIFIED, token: "credencial-ficticia" });
  stubs.reserve.mockReset().mockResolvedValue({ permitido: true, reintentarEn: new Date("2026-11-26T20:01:00Z") });
  stubs.findUsuario.mockReset().mockResolvedValue({ phoneNumber: "51911222333" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function completeComposedPortal() {
  const http = { getSesion: getPortalSesionResponse, postOperacion: postPortalOperacionResponse };
  const exchange = await http.postOperacion(createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }), Operation.SESSION);
  expect(exchange.status).toBe(200);
  const token = exchange.cookies.get("minsa_verificacion_web")!.value;
  const csrf = (await exchange.json()).csrf;
  const headers = { Cookie: `minsa_verificacion_web=${token}`, "X-CSRF-Token": csrf };
  const documento = await http.postOperacion(
    createPortalRouteRequest("documento", { tipoDocumento: "01", numeroDocumento: "12345678" }, headers),
    Operation.DOCUMENTO,
  );
  expect(documento.status).toBe(200);
  const codigo = await http.postOperacion(createPortalRouteRequest("codigo", { codigo: "1234" }, headers), Operation.CODIGO);
  return { http, codigo, headers };
}

describe("composición efectiva del portal seguro", () => {
  it("sin configuración no crea adaptadores y ambas operaciones responden con error seguro", async () => {
    vi.mocked(getPortalVerificacionConfig).mockReturnValue(undefined);
    const request = createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL });
    const post = await postPortalOperacionResponse(request, Operation.SESSION);
    const get = await getPortalSesionResponse(request);
    expect([get.status, post.status]).toEqual([503, 503]);
    expect(await post.json()).toMatchObject({ error: "SERVICE_UNAVAILABLE" });
    expect(createPrismaSolicitudVerificacionStore).not.toHaveBeenCalled();
    expect(createPrismaPortalVerificacionStore).not.toHaveBeenCalled();
  });

  it("sin proveedor criptográfico no crea persistencia ni una sesión degradada", async () => {
    vi.mocked(findVerificacionCryptoProvider).mockReturnValue(undefined);
    const response = await postPortalOperacionResponse(
      createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }),
      Operation.SESSION,
    );
    expect(response.status).toBe(503);
    expect(createPrismaSolicitudVerificacionStore).not.toHaveBeenCalled();
  });

  it.each(["consulta", "canje"])("conserva un diagnóstico seguro si construir la composición falla: %s", async (operation) => {
    vi.mocked(getPortalVerificacionConfig).mockImplementation(() => {
      throw new TypeError("SQL conexion-privada credencial-MARCADOR");
    });
    const request = createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL });
    const response =
      operation === "consulta" ? await getPortalSesionResponse(request) : await postPortalOperacionResponse(request, Operation.SESSION);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(JSON.stringify(await response.json())).not.toMatch(/SQL|conexion-privada|credencial-MARCADOR/);
  });

  it("conecta MINSA con señales, límites compartidos y consulta exclusivamente phoneNumber", async () => {
    const { codigo, http, headers } = await completeComposedPortal();
    expect(codigo.status).toBe(200);
    expect(await codigo.json()).toMatchObject({ paso: "VINCULO", numeroWhatsappEnmascarado: "****2333" });
    expect(validateUser).toHaveBeenCalledExactlyOnceWith("12345678", "01", expect.any(AbortSignal));
    expect(verifyCode).toHaveBeenCalledExactlyOnceWith("desafio-ficticio", "1234", expect.any(AbortSignal));
    expect(prisma.usuario.findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { waId: fixture.state.fila.waId },
      select: { phoneNumber: true },
    });
    expect(stubs.reserve).toHaveBeenCalledWith(expect.objectContaining({ limite: 10, ventanaMs: 60_000 }));
    expect(stubs.reserve.mock.calls.every(([reservation]) => /^[a-f0-9]{64}$/.test(reservation.clave))).toBe(true);
    stubs.findUsuario.mockResolvedValueOnce({ phoneNumber: null }).mockResolvedValueOnce(null);
    for (let index = 0; index < 2; index++) {
      const response = await http.getSesion(new Request("https://responde.example.test/api/verificacion/sesion", { headers }));
      expect(response.status).toBe(200);
      expect((await response.json()).numeroWhatsappEnmascarado).toBeUndefined();
    }
  });

  it.each(["WEB_VERIFICATION_ENABLED", "DATABASE_ENABLED"])("%s apagado evita consultas y proveedores", async (flag) => {
    vi.stubEnv(flag, "false");
    const response = await postPortalOperacionResponse(
      createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }),
      Operation.SESSION,
    );
    expect(response.status).toBe(503);
    expect(stubs.reserve).not.toHaveBeenCalled();
    expect(fixture.dependencies.portalStore.findSolicitudByInicioHash).not.toHaveBeenCalled();
    expect(validateUser).not.toHaveBeenCalled();
  });

  it("un límite agotado rechaza antes de consultar la solicitud", async () => {
    stubs.reserve.mockResolvedValue({ permitido: false, reintentarEn: new Date("2026-11-26T20:01:00Z") });
    const response = await postPortalOperacionResponse(
      createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }),
      Operation.SESSION,
    );
    expect(response.status).toBe(429);
    expect(fixture.dependencies.portalStore.findSolicitudByInicioHash).not.toHaveBeenCalled();
  });

  it("en producción canjea el token sin requerir un resolvedor IP", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await postPortalOperacionResponse(
      createPortalRouteRequest("sesion", { token: TOKEN_INICIO_PORTAL }),
      Operation.SESSION,
    );
    expect(response.status).toBe(200);
    expect(stubs.reserve).toHaveBeenCalledOnce();
    expect(fixture.dependencies.portalStore.findSolicitudByInicioHash).toHaveBeenCalledOnce();
  });
});
