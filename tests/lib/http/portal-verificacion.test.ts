import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { createPortalVerificacionService } from "@/lib/verificacion/portal-verificacion-service";
import {
  createPortalCookieHeaders,
  createPortalHttpFixture,
  createPortalRouteRequest,
  createVerificacionLimitOutcome,
  exchangePortalSesion,
} from "@/tests/support/portal-rutas";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import type { VerificacionLimitOutcome } from "@/lib/types/verificacion/limites-verificacion.types";
import { createPortalFixture, TOKEN_INICIO_PORTAL } from "@/tests/support/portal-verificacion";

const portalOrigin = "https://responde.example.test";
let portalFixture: ReturnType<typeof createPortalFixture>;
let portalHttp: ReturnType<typeof createPortalHttpFixture>;
let reservePortalLimit: ReturnType<
  typeof vi.fn<(scope: AmbitoLimiteVerificacion, accessHash: string) => Promise<VerificacionLimitOutcome>>
>;

beforeEach(() => {
  portalFixture = createPortalFixture();
  reservePortalLimit = vi.fn(async () => createVerificacionLimitOutcome());
  portalHttp = createPortalHttpFixture(portalFixture, {
    config: portalFixture.dependencies.config,
    service: createPortalVerificacionService(portalFixture.dependencies),
    now: portalFixture.dependencies.now,
    isEnabled: portalFixture.dependencies.isEnabled,
    reserveLimit: reservePortalLimit,
  });
});

describe("API segura del portal de verificación", () => {
  it("un token de inicio vencido responde 404 sin crear una cookie ni revelar el token", async () => {
    portalFixture.state.fila.venceEn = portalFixture.dependencies.now();
    const portalResponse = await exchangePortalSesion(portalHttp);
    expect(portalResponse.status).toBe(404);
    expect(portalResponse.headers.has("set-cookie")).toBe(false);
    expect(portalFixture.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
    expect(JSON.stringify(await portalResponse.json())).not.toContain(TOKEN_INICIO_PORTAL);
  });
  it.each(["desconocida", "__proto__", "constructor"])(
    "la acción %s no se transforma en cancelación ni consume cupos",
    async (operation) => {
      await exchangePortalSesion(portalHttp);
      reservePortalLimit.mockClear();
      const portalResponse = await portalHttp.postOperacion(
        createPortalRouteRequest(PortalVerificacionOperation.CANCEL, {}, createPortalCookieHeaders(portalFixture)),
        operation as PortalVerificacionOperation,
      );
      expect(portalResponse.status).toBe(400);
      expect(portalFixture.state.fila.estado).toBe(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO);
      expect(portalFixture.transition).not.toHaveBeenCalled();
      expect(reservePortalLimit).not.toHaveBeenCalled();
    },
  );

  it.each([
    { tipoDocumento: "01", numeroDocumento: "1234567" },
    { tipoDocumento: "01", numeroDocumento: "123456789" },
    { tipoDocumento: "01", numeroDocumento: "1234abcd" },
    { tipoDocumento: "03", numeroDocumento: "12345678" },
  ])("valida el formato del documento en la frontera: $tipoDocumento/$numeroDocumento", async (datos) => {
    await exchangePortalSesion(portalHttp);
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(PortalVerificacionOperation.DOCUMENTO, datos, createPortalCookieHeaders(portalFixture)),
      PortalVerificacionOperation.DOCUMENTO,
    );
    expect(portalResponse.status).toBe(400);
    expect(portalFixture.dependencies.validateDocumento).not.toHaveBeenCalled();
    expect(portalFixture.state.fila.intentosDocumento).toBe(0);
  });

  it("acepta el carné de extranjería de nueve dígitos conforme al contrato del proveedor", async () => {
    await exchangePortalSesion(portalHttp);
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.DOCUMENTO,
        { tipoDocumento: "03", numeroDocumento: "123456789" },
        createPortalCookieHeaders(portalFixture),
      ),
      PortalVerificacionOperation.DOCUMENTO,
    );
    expect(portalResponse.status).toBe(200);
    expect(portalFixture.dependencies.validateDocumento).toHaveBeenCalledExactlyOnceWith("123456789", "03");
    expect((await portalResponse.json()).paso).toBe(PortalVerificacionStep.CODIGO);
  });

  it.each(["123", "123456789", "abc1"])("rechaza el código %s en la frontera sin consultar el proveedor", async (codigo) => {
    await exchangePortalSesion(portalHttp);
    await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.DOCUMENTO,
        { tipoDocumento: "01", numeroDocumento: "12345678" },
        createPortalCookieHeaders(portalFixture),
      ),
      PortalVerificacionOperation.DOCUMENTO,
    );
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(PortalVerificacionOperation.CODIGO, { codigo }, createPortalCookieHeaders(portalFixture)),
      PortalVerificacionOperation.CODIGO,
    );
    expect(portalResponse.status).toBe(400);
    expect(portalFixture.dependencies.verifyCodigo).not.toHaveBeenCalled();
    expect(portalFixture.state.fila.intentosCodigo).toBe(0);
  });

  it.each([PortalVerificacionOperation.CODIGO, PortalVerificacionOperation.RESEND, PortalVerificacionOperation.CANCEL])(
    "exige CSRF en la acción %s sin modificar la solicitud",
    async (operation) => {
      await exchangePortalSesion(portalHttp);
      await portalHttp.postOperacion(
        createPortalRouteRequest(
          PortalVerificacionOperation.DOCUMENTO,
          { tipoDocumento: "01", numeroDocumento: "12345678" },
          createPortalCookieHeaders(portalFixture),
        ),
        PortalVerificacionOperation.DOCUMENTO,
      );
      const version = portalFixture.state.fila.versionFila;
      const portalResponse = await portalHttp.postOperacion(
        createPortalRouteRequest(operation, operation === PortalVerificacionOperation.CODIGO ? { code: "1234" } : {}, {
          Cookie: createPortalCookieHeaders(portalFixture).Cookie,
        }),
        operation,
      );
      expect(portalResponse.status).toBe(403);
      expect(portalFixture.state.fila.versionFila).toBe(version);
      expect(portalFixture.dependencies.verifyCodigo).not.toHaveBeenCalled();
      expect(portalFixture.dependencies.validateDocumento).toHaveBeenCalledTimes(1);
    },
  );

  it("devuelve Retry-After calculado desde la reserva compartida y cabeceras privadas", async () => {
    const reloj = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-26T20:00:00Z"));
    reservePortalLimit.mockResolvedValue({ permitido: false, reintentarEn: new Date("2026-11-26T20:01:31Z") });
    try {
      const portalResponse = await exchangePortalSesion(portalHttp);
      expect(portalResponse.status).toBe(429);
      expect(portalResponse.headers.get("retry-after")).toBe("91");
      expect(portalResponse.headers.get("permissions-policy")).toContain("camera=()");
      expect(portalResponse.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    } finally {
      reloj.mockRestore();
    }
  });
  it("un GET con el token en la URL no canjea ni crea una cookie", async () => {
    const portalResponse = await portalHttp.getSesion(new Request(`${portalOrigin}/api/verificacion/sesion?v=${TOKEN_INICIO_PORTAL}`));

    expect(portalResponse.status).toBe(401);
    expect(portalFixture.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
    expect(portalResponse.headers.has("set-cookie")).toBe(false);
    expect(portalResponse.headers.get("cache-control")).toContain("no-store");
    expect(portalResponse.headers.get("referrer-policy")).toBe("no-referrer");
    expect(portalResponse.headers.get("content-security-policy")).toContain("default-src 'none'");
  });

  it("canjea mediante POST y guarda una cookie opaca protegida con vigencia acotada", async () => {
    const portalResponse = await exchangePortalSesion(portalHttp);
    const vista = await portalResponse.json();
    const cookie = portalResponse.headers.get("set-cookie") ?? "";

    expect(portalResponse.status).toBe(200);
    expect(vista.paso).toBe(PortalVerificacionStep.DOCUMENTO);
    expect(vista.csrf).toBeTruthy();
    expect(JSON.stringify(vista)).not.toContain(portalFixture.tokenSesion());
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toMatch(/SameSite=strict/i);
    expect(cookie).toContain("Path=/api/verificacion");
    expect(cookie).not.toContain("Domain=");
    expect(cookie).toContain("Max-Age=600");
  });

  it("recarga por cookie sin volver a consumir el enlace", async () => {
    await exchangePortalSesion(portalHttp);
    const portalResponse = await portalHttp.getSesion(
      new Request(`${portalOrigin}/api/verificacion/sesion`, { headers: createPortalCookieHeaders(portalFixture) }),
    );

    expect(portalResponse.status).toBe(200);
    expect((await portalResponse.json()).csrf).toBe(portalFixture.dependencies.crypto.createSesionCsrf(portalFixture.tokenSesion()));
    expect(portalFixture.dependencies.portalStore.exchangeInicioTokenForSesionWeb).toHaveBeenCalledOnce();
  });

  it("la consulta de sesión reserva solamente una cuota por hash antes de leer la solicitud", async () => {
    await exchangePortalSesion(portalHttp);
    reservePortalLimit.mockClear();
    vi.mocked(portalFixture.dependencies.portalStore.findSolicitudBySesionHash).mockClear();
    const portalResponse = await portalHttp.getSesion(
      new Request(`${portalOrigin}/api/verificacion/sesion`, { headers: createPortalCookieHeaders(portalFixture) }),
    );

    expect(portalResponse.status).toBe(200);
    expect(reservePortalLimit).toHaveBeenCalledOnce();
    expect(reservePortalLimit.mock.calls[0][1]).toMatch(/^consulta:/);
    expect(portalFixture.dependencies.portalStore.findSolicitudBySesionHash).toHaveBeenCalledOnce();
    expect(reservePortalLimit.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(portalFixture.dependencies.portalStore.findSolicitudBySesionHash).mock.invocationCallOrder[0],
    );
  });

  it("las cookies opacas inexistentes reservan únicamente cuotas independientes por hash", async () => {
    const states: number[] = [];
    for (const valor of [21, 22, 23, 24]) {
      const token = Buffer.alloc(32, valor).toString("base64url");
      const portalResponse = await portalHttp.getSesion(
        new Request(`${portalOrigin}/api/verificacion/sesion`, {
          headers: { Cookie: `minsa_verificacion_web=${token}` },
        }),
      );
      states.push(portalResponse.status);
    }

    expect(states).toEqual([404, 404, 404, 404]);
    expect(reservePortalLimit).toHaveBeenCalledTimes(4);
    expect(new Set(reservePortalLimit.mock.calls.map(([, clave]) => clave)).size).toBe(4);
    expect(reservePortalLimit.mock.calls.every(([, clave]) => /^consulta:[a-f0-9]{64}$/.test(clave))).toBe(true);
    expect(portalFixture.dependencies.portalStore.findSolicitudBySesionHash).toHaveBeenCalledTimes(4);
  });

  it.each(["forjado", "A".repeat(42), `${"A".repeat(42)}B`])(
    "la cookie inválida %s no consume cupo ni consulta persistencia",
    async (token) => {
      const portalResponse = await portalHttp.getSesion(
        new Request(`${portalOrigin}/api/verificacion/sesion`, {
          headers: { Cookie: `minsa_verificacion_web=${token}` },
        }),
      );
      expect(portalResponse.status).toBe(404);
      expect(reservePortalLimit).not.toHaveBeenCalled();
      expect(portalFixture.dependencies.portalStore.findSolicitudBySesionHash).not.toHaveBeenCalled();
    },
  );

  it("el canje valida una cookie presente antes de reservar cupos", async () => {
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.SESSION,
        { token: TOKEN_INICIO_PORTAL },
        {
          Cookie: "minsa_verificacion_web=forjado",
        },
      ),
      PortalVerificacionOperation.SESSION,
    );
    expect(portalResponse.status).toBe(404);
    expect(reservePortalLimit).not.toHaveBeenCalled();
    expect(portalFixture.dependencies.portalStore.findSolicitudByInicioHash).not.toHaveBeenCalled();
  });
});
