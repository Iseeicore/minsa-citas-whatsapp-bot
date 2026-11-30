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
import { configureLogger } from "@/lib/observability/logger";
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

describe("controles de entrada del portal de verificación", () => {
  it("rechaza cookies duplicadas sin consumir cupos ni consultar la sesión", async () => {
    const token = portalFixture.dependencies.generateSecureToken().token;
    const portalResponse = await portalHttp.getSesion(
      new Request(`${portalOrigin}/api/verificacion/sesion`, {
        headers: { Cookie: `minsa_verificacion_web=${token}; minsa_verificacion_web=${token}` },
      }),
    );
    expect(portalResponse.status).toBe(404);
    expect(reservePortalLimit).not.toHaveBeenCalled();
    expect(portalFixture.dependencies.portalStore.findSolicitudBySesionHash).not.toHaveBeenCalled();
  });

  it.each(["forjado", `${"A".repeat(42)}B`])("el token de inicio inválido %s no consume cupo", async (token) => {
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(PortalVerificacionOperation.SESSION, { token }),
      PortalVerificacionOperation.SESSION,
    );
    expect(portalResponse.status).toBe(404);
    expect(reservePortalLimit).not.toHaveBeenCalled();
  });

  it("el canje no requiere conocer la IP ni utiliza cabeceras de proxy aportadas por el cliente", async () => {
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.SESSION,
        { token: TOKEN_INICIO_PORTAL },
        {
          "X-Forwarded-For": "127.0.0.1",
          Forwarded: "for=127.0.0.1",
        },
      ),
      PortalVerificacionOperation.SESSION,
    );
    expect(portalResponse.status).toBe(200);
    expect(reservePortalLimit).toHaveBeenCalledOnce();
    expect(reservePortalLimit).toHaveBeenCalledWith(AmbitoLimiteVerificacion.CANJE, expect.stringMatching(/^[a-f0-9]{64}$/));
  });

  it("la consulta autenticada conserva una cuota propia sin modificar la solicitud", async () => {
    await exchangePortalSesion(portalHttp);
    const version = portalFixture.state.fila.versionFila;
    reservePortalLimit.mockClear().mockResolvedValue(createVerificacionLimitOutcome(false));
    const portalResponse = await portalHttp.getSesion(
      new Request(`${portalOrigin}/api/verificacion/sesion`, { headers: createPortalCookieHeaders(portalFixture) }),
    );
    expect(portalResponse.status).toBe(429);
    expect(reservePortalLimit).toHaveBeenCalledOnce();
    expect(reservePortalLimit.mock.calls[0][1]).toMatch(/^consulta:/);
    expect(portalFixture.state.fila.versionFila).toBe(version);
    expect(portalFixture.dependencies.portalStore.findSolicitudBySesionHash).not.toHaveBeenCalled();
  });

  it("los tokens de inicio inexistentes no consumen cupos compartidos entre ciudadanos", async () => {
    const states: number[] = [];
    for (const valor of [31, 32, 33]) {
      const token = Buffer.alloc(32, valor).toString("base64url");
      states.push(
        (
          await portalHttp.postOperacion(
            createPortalRouteRequest(PortalVerificacionOperation.SESSION, { token }),
            PortalVerificacionOperation.SESSION,
          )
        ).status,
      );
    }
    expect(states).toEqual([404, 404, 404]);
    expect(reservePortalLimit).toHaveBeenCalledTimes(3);
    expect(new Set(reservePortalLimit.mock.calls.map(([, clave]) => clave)).size).toBe(3);
    expect(reservePortalLimit.mock.calls.every(([, clave]) => /^[a-f0-9]{64}$/.test(clave))).toBe(true);
    expect(portalFixture.dependencies.portalStore.findSolicitudByInicioHash).toHaveBeenCalledTimes(3);
  });

  it.each(["", "https://evil.example.test", "https://responde.example.test.evil.test"])(
    "rechaza el origen %s antes de acceder al servicio",
    async (origin) => {
      const portalResponse = await portalHttp.postOperacion(
        createPortalRouteRequest(PortalVerificacionOperation.SESSION, { token: TOKEN_INICIO_PORTAL }, { Origin: origin }),
        PortalVerificacionOperation.SESSION,
      );

      expect(portalResponse.status).toBe(403);
      expect(portalFixture.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
      expect(reservePortalLimit).not.toHaveBeenCalled();
    },
  );

  it("rechaza datos de formulario aunque procedan del origen permitido", async () => {
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.SESSION,
        { token: TOKEN_INICIO_PORTAL },
        { "Content-Type": "application/x-www-form-urlencoded" },
      ),
      PortalVerificacionOperation.SESSION,
    );

    expect(portalResponse.status).toBe(400);
    expect(portalFixture.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
  });

  it.each(["", "forjado", "A".repeat(43)])("rechaza el CSRF %s antes de consultar MINSA", async (csrf) => {
    await exchangePortalSesion(portalHttp);
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.DOCUMENTO,
        { tipoDocumento: "01", numeroDocumento: "12345678" },
        { ...createPortalCookieHeaders(portalFixture), "X-CSRF-Token": csrf },
      ),
      PortalVerificacionOperation.DOCUMENTO,
    );

    expect(portalResponse.status).toBe(403);
    expect(portalFixture.dependencies.validateDocumento).not.toHaveBeenCalled();
  });

  it("procesa el documento con cookie y CSRF sin devolver el dato sensible", async () => {
    await exchangePortalSesion(portalHttp);
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.DOCUMENTO,
        { tipoDocumento: "01", numeroDocumento: "12345678" },
        createPortalCookieHeaders(portalFixture),
      ),
      PortalVerificacionOperation.DOCUMENTO,
    );

    expect(portalResponse.status).toBe(200);
    const cuerpo = JSON.stringify(await portalResponse.json());
    expect(cuerpo).toContain(PortalVerificacionStep.CODIGO);
    expect(cuerpo).not.toMatch(/12345678|desafio-ficticio/);
  });

  it("no borra la cookie de una sesión legítima ante un enlace ajeno o inválido", async () => {
    await exchangePortalSesion(portalHttp);
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(
        PortalVerificacionOperation.SESSION,
        { token: Buffer.alloc(32, 22).toString("base64url") },
        createPortalCookieHeaders(portalFixture),
      ),
      PortalVerificacionOperation.SESSION,
    );

    expect(portalResponse.status).toBe(404);
    expect(portalResponse.headers.has("set-cookie")).toBe(false);
    expect(portalFixture.state.fila.estado).toBe(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO);
  });

  it("confirma la cancelación antes de eliminar la cookie", async () => {
    await exchangePortalSesion(portalHttp);
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(PortalVerificacionOperation.CANCEL, {}, createPortalCookieHeaders(portalFixture)),
      PortalVerificacionOperation.CANCEL,
    );

    expect(portalResponse.status).toBe(200);
    expect(portalFixture.state.fila.estado).toBe(EstadoSolicitudVerificacion.CANCELADA);
    expect(portalResponse.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("no elimina la cookie ni revierte una solicitud ya completada", async () => {
    await exchangePortalSesion(portalHttp);
    portalFixture.state.fila.estado = EstadoSolicitudVerificacion.COMPLETADA;
    const portalResponse = await portalHttp.postOperacion(
      createPortalRouteRequest(PortalVerificacionOperation.CANCEL, {}, createPortalCookieHeaders(portalFixture)),
      PortalVerificacionOperation.CANCEL,
    );

    expect(portalResponse.status).toBe(409);
    expect(portalResponse.headers.has("set-cookie")).toBe(false);
    expect(portalFixture.state.fila.estado).toBe(EstadoSolicitudVerificacion.COMPLETADA);
  });

  it("rechaza el límite del token agotado antes del canje", async () => {
    reservePortalLimit.mockResolvedValue(createVerificacionLimitOutcome(false));
    const portalResponse = await exchangePortalSesion(portalHttp);

    expect(portalResponse.status).toBe(429);
    expect(portalFixture.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
    expect(reservePortalLimit).toHaveBeenCalledOnce();
  });

  it("no imprime mensajes del proveedor, credenciales ni datos personales cuando falla MINSA", async () => {
    await exchangePortalSesion(portalHttp);
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea) });
    vi.mocked(portalFixture.dependencies.validateDocumento).mockRejectedValue(new TypeError("SELECT privado 12345678 credencial-MARCADOR"));
    try {
      const portalResponse = await portalHttp.postOperacion(
        createPortalRouteRequest(
          PortalVerificacionOperation.DOCUMENTO,
          { tipoDocumento: "01", numeroDocumento: "12345678" },
          createPortalCookieHeaders(portalFixture),
        ),
        PortalVerificacionOperation.DOCUMENTO,
      );

      expect(portalResponse.status).toBe(503);
      expect(`${JSON.stringify(await portalResponse.json())}${lineas.join("\n")}`).not.toMatch(/SELECT|12345678|credencial-MARCADOR/);
    } finally {
      restaurar();
    }
  });

  it("rechaza una vista interna que intente incluir una credencial en la respuesta", async () => {
    await exchangePortalSesion(portalHttp);
    const servicio = createPortalVerificacionService(portalFixture.dependencies);
    vi.spyOn(servicio, "getSesionVista").mockResolvedValue(
      Object.assign({ paso: PortalVerificacionStep.DOCUMENTO }, { bearer: "credencial-MARCADOR" }),
    );
    const controladorEstricto = createPortalHttpFixture(portalFixture, {
      config: portalFixture.dependencies.config,
      service: servicio,
      isEnabled: portalFixture.dependencies.isEnabled,
      now: portalFixture.dependencies.now,
      reserveLimit: reservePortalLimit,
    });

    const portalResponse = await controladorEstricto.getSesion(
      new Request(`${portalOrigin}/api/verificacion/sesion`, { headers: createPortalCookieHeaders(portalFixture) }),
    );

    expect(portalResponse.status).toBe(503);
    expect(JSON.stringify(await portalResponse.json())).not.toContain("credencial-MARCADOR");
  });

  it("limita el cuerpo en lectura por bloques sin cargarlo completo con text", async () => {
    const solicitud = createPortalRouteRequest(PortalVerificacionOperation.SESSION, { token: "x".repeat(2048) });
    const readText = vi.spyOn(solicitud, "text");

    const portalResponse = await portalHttp.postOperacion(solicitud, PortalVerificacionOperation.SESSION);

    expect(portalResponse.status).toBe(400);
    expect(readText).not.toHaveBeenCalled();
    expect(portalFixture.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
  });
});
