import { getHttpSignal, getRemainingHttpTimeMs } from "@/lib/http/request-context";
import { configureLogger } from "@/lib/observability/logger";
import type { VerificacionLimitOutcome } from "@/lib/types/verificacion/limites-verificacion.types";
import { createVerificacionWorkerRequest, createWorkerHttpFixture } from "@/tests/support/worker-http";
import { createVerificacionMaintenanceSummary } from "@/tests/support/worker-verificacion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const workerSecret = "worker-secreto-servidor-0123456789abcdef";
const maintenanceSummary = createVerificacionMaintenanceSummary({
  vencidas: 1,
  purgadas: 2,
  mensajesEnmascarados: 3,
  entradasProcesadas: 1,
});
let runMaintenance: ReturnType<typeof vi.fn<(entrada: { limite: number }) => Promise<typeof maintenanceSummary>>>;
let workerHttp: ReturnType<typeof createWorkerHttpFixture>;
let restoreLogger: (() => void) | undefined;
let reserveAttempt: ReturnType<typeof vi.fn<() => Promise<VerificacionLimitOutcome>>>;

afterEach(() => {
  restoreLogger?.();
  restoreLogger = undefined;
  vi.unstubAllEnvs();
});

beforeEach(() => {
  runMaintenance = vi.fn(async () => maintenanceSummary);
  reserveAttempt = vi.fn(async () => ({ permitido: true, reintentarEn: new Date("2026-11-26T20:01:00Z") }));
  workerHttp = createWorkerHttpFixture({
    config: { secret: workerSecret, jobTimeoutMs: 30_000 },
    runMaintenance: runMaintenance,
    reserveAuthAttempt: reserveAttempt,
    getMonotonicTimeMs: () => 500,
  });
});

describe("mantenimiento interno autenticado", () => {
  it("limita intentos fallidos sin bloquear la operación autenticada", async () => {
    reserveAttempt.mockResolvedValue({ permitido: false, reintentarEn: new Date("2026-11-26T20:01:00Z") });
    const rejectedResponse = await workerHttp(createVerificacionWorkerRequest("{}", "Bearer inválido"));
    expect(rejectedResponse.status).toBe(429);
    expect(rejectedResponse.headers.has("retry-after")).toBe(true);
    expect(reserveAttempt).toHaveBeenCalledOnce();
    expect(runMaintenance).not.toHaveBeenCalled();
    expect((await workerHttp(createVerificacionWorkerRequest())).status).toBe(200);
    expect(reserveAttempt).toHaveBeenCalledOnce();
    expect(runMaintenance).toHaveBeenCalledOnce();
  });

  it("registra cada rechazo de autorización sin publicar el valor de la cabecera", async () => {
    const lineas: string[] = [];
    restoreLogger = configureLogger({ level: "warn", sink: (_nivel, linea) => lineas.push(linea) });
    expect((await workerHttp(createVerificacionWorkerRequest("{}", `Bearer secreto-no-publicar-${workerSecret}`))).status).toBe(401);
    expect(lineas).toHaveLength(1);
    expect(JSON.parse(lineas[0])).toMatchObject({ event: "verificacion.worker_access_denied", limited: false });
    expect(lineas.join("\n")).not.toContain(workerSecret);
    expect(lineas.join("\n")).not.toContain("secreto-no-publicar");
  });

  it("reserva el presupuesto compartido de rechazos sin entregar credenciales al limitador", async () => {
    expect((await workerHttp(createVerificacionWorkerRequest("{}", "Bearer primer-intento"))).status).toBe(401);
    expect((await workerHttp(createVerificacionWorkerRequest("{}", "Bearer segundo-intento"))).status).toBe(401);

    expect(reserveAttempt).toHaveBeenNthCalledWith(1);
    expect(reserveAttempt).toHaveBeenNthCalledWith(2);
    expect(runMaintenance).not.toHaveBeenCalled();
  });

  it("rechaza una credencial demasiado larga sin entregarla al limitador", async () => {
    const maintenanceResponse = await workerHttp(createVerificacionWorkerRequest("{}", `Bearer ${"x".repeat(1000)}`));

    expect(maintenanceResponse.status).toBe(401);
    expect(reserveAttempt).toHaveBeenCalledExactlyOnceWith();
    expect(runMaintenance).not.toHaveBeenCalled();
  });

  it("ejecuta el enmascarado histórico exclusivamente cuando se solicita de manera explícita", async () => {
    expect((await workerHttp(createVerificacionWorkerRequest('{"limite":2,"enmascararHistorico":true}'))).status).toBe(200);
    expect(runMaintenance).toHaveBeenCalledExactlyOnceWith({ limite: 2, enmascararHistorico: true });
  });
  it.each(["", "Bearer incorrecto", "Basic usuario:clave", `Bearer ${workerSecret} extra`])(
    "rechaza autorización inválida %s sin ejecutar limpieza",
    async (authorization) => {
      const maintenanceResponse = await workerHttp(createVerificacionWorkerRequest("{}", authorization));
      expect(maintenanceResponse.status).toBe(401);
      expect(runMaintenance).not.toHaveBeenCalled();
      expect(maintenanceResponse.headers.get("cache-control")).toContain("no-store");
      expect(maintenanceResponse.headers.has("access-control-allow-origin")).toBe(false);
    },
  );

  it("falla cerrado si el secreto no está configurado", async () => {
    const sinConfiguracion = createWorkerHttpFixture({
      config: undefined,
      runMaintenance: runMaintenance,
      reserveAuthAttempt: reserveAttempt,
      getMonotonicTimeMs: () => 500,
    });
    expect((await sinConfiguracion(createVerificacionWorkerRequest())).status).toBe(503);
    expect(runMaintenance).not.toHaveBeenCalled();
  });

  it("ejecuta el lote por defecto y devuelve exclusivamente contadores seguros", async () => {
    const maintenanceResponse = await workerHttp(createVerificacionWorkerRequest());
    expect(maintenanceResponse.status).toBe(200);
    expect(runMaintenance).toHaveBeenCalledExactlyOnceWith({ limite: 25 });
    expect(await maintenanceResponse.json()).toEqual(maintenanceSummary);
  });

  it("permite limpieza autenticada aunque el flujo público esté desactivado", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
    expect((await workerHttp(createVerificacionWorkerRequest())).status).toBe(200);
    expect(runMaintenance).toHaveBeenCalledExactlyOnceWith({ limite: 25 });
  });

  it.each(['{"limite":0}', '{"limite":101}', '{"limite":1.5}', '{"limite":1,"url":"http://evil.test"}', "{", `"${"x".repeat(200)}"`])(
    "rechaza cuerpo inválido %s antes del trabajo",
    async (body) => {
      expect((await workerHttp(createVerificacionWorkerRequest(body))).status).toBe(400);
      expect(runMaintenance).not.toHaveBeenCalled();
    },
  );

  it("rechaza formularios y solicitudes de navegador con Origin", async () => {
    expect(
      (await workerHttp(createVerificacionWorkerRequest("{}", `Bearer ${workerSecret}`, { "Content-Type": "text/plain" }))).status,
    ).toBe(400);
    expect(
      (await workerHttp(createVerificacionWorkerRequest("{}", `Bearer ${workerSecret}`, { Origin: "https://example.test" }))).status,
    ).toBe(401);
    expect(runMaintenance).not.toHaveBeenCalled();
  });

  it("transmite un plazo real al trabajo y conserva señal dentro de la operación asíncrona", async () => {
    let signal: AbortSignal | undefined;
    let tiempoRestanteMs: number | undefined;
    runMaintenance.mockImplementation(async () => {
      await Promise.resolve();
      signal = getHttpSignal();
      tiempoRestanteMs = getRemainingHttpTimeMs(500);
      return maintenanceSummary;
    });
    const maintenanceResponse = await workerHttp(createVerificacionWorkerRequest('{"limite":2}'));
    expect(maintenanceResponse.status).toBe(200);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
    expect(tiempoRestanteMs).toBe(30_000);
    expect(getHttpSignal()).toBeUndefined();
  });

  it("el vencimiento aborta el transporte sin publicar credenciales ni el error original", async () => {
    const registros: unknown[] = [];
    restoreLogger = configureLogger({
      level: "info",
      sink: (_nivel, linea) => {
        registros.push(linea);
      },
    });
    runMaintenance.mockImplementation(
      async () =>
        new Promise((_resolve, rechazar) => {
          const signal = getHttpSignal();
          if (!signal) return rechazar(new TypeError("Falta señal"));
          signal.addEventListener("abort", () => rechazar(new Error(`SQL ${workerSecret} DNI 12345678`)), { once: true });
        }),
    );
    const acotado = createWorkerHttpFixture({
      config: { secret: workerSecret, jobTimeoutMs: 10 },
      runMaintenance: runMaintenance,
      reserveAuthAttempt: reserveAttempt,
      getMonotonicTimeMs: () => 500,
    });
    const maintenanceResponse = await acotado(createVerificacionWorkerRequest());
    expect(maintenanceResponse.status).toBe(503);
    const publicado = JSON.stringify({ vista: await maintenanceResponse.json(), registros });
    expect(publicado).not.toContain(workerSecret);
    expect(publicado).not.toContain("12345678");
    expect(publicado).not.toContain("SQL");
    expect(registros).toHaveLength(1);
  });

  it("rechaza propiedades sensibles accidentales en el resultado antes de responder", async () => {
    runMaintenance.mockResolvedValue({ ...maintenanceSummary, bearer: workerSecret } as typeof maintenanceSummary);
    const maintenanceResponse = await workerHttp(createVerificacionWorkerRequest());
    expect(maintenanceResponse.status).toBe(503);
    expect(JSON.stringify(await maintenanceResponse.json())).not.toContain(workerSecret);
  });
});
