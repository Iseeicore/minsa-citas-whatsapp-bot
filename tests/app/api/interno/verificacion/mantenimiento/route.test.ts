import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { WORKER_AUTHORIZATION_ATTEMPTS_KEY } from "@/lib/constants/verificacion/worker-authorization";
import { WORKER_AUTHORIZATION_ATTEMPT_LIMIT, WORKER_AUTHORIZATION_WINDOW_MS } from "@/lib/constants/limits/worker-authorization";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { createVerificacionMaintenanceSummary } from "@/tests/support/worker-verificacion";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stubs = vi.hoisted(() => ({ config: vi.fn(), crypto: vi.fn(), reserve: vi.fn(), run: vi.fn() }));
vi.mock("@/lib/config/verificacion-worker", () => ({ findVerificacionWorkerConfig: stubs.config }));
vi.mock("@/lib/composition/verificacion-crypto", () => ({ findVerificacionCryptoProvider: stubs.crypto }));
vi.mock("@/lib/composition/verificacion-maintenance", () => ({ runVerificacionMaintenance: stubs.run }));
vi.mock("@/lib/verificacion/limite-verificacion-store", () => ({
  createPrismaLimiteVerificacionStore: () => ({ reserveVerificacionAttempt: stubs.reserve }),
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
const secret = "worker-servidor-prueba-0123456789abcdef";
const summary = createVerificacionMaintenanceSummary({ vencidas: 1, mensajesEnmascarados: 1 });
let post: typeof import("@/app/api/interno/verificacion/mantenimiento/route").POST;
function createRequest(body: unknown, authorization?: string) {
  return new Request("https://responde.example.test/api/interno/verificacion/mantenimiento", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
    body: JSON.stringify(body),
  });
}
beforeEach(async () => {
  vi.resetModules();
  stubs.config.mockReset().mockReturnValue({ secret: secret, jobTimeoutMs: 50_000 });
  stubs.crypto.mockReset().mockReturnValue(createVerificacionCryptoFixture());
  stubs.run.mockReset().mockResolvedValue(summary);
  stubs.reserve.mockReset().mockResolvedValue({ permitido: true, reintentarEn: new Date("2026-11-26T20:01:00Z") });
  post = (await import("@/app/api/interno/verificacion/mantenimiento/route")).POST;
});

describe("ruta interna real de mantenimiento", () => {
  it("los intentos rechazados comparten una clave fija y no consumen el acceso autorizado", async () => {
    stubs.reserve.mockResolvedValue({ permitido: false, reintentarEn: new Date("2026-11-26T20:01:00Z") });
    expect((await post(createRequest({}, "Bearer intento-no-autorizado"))).status).toBe(429);
    expect(stubs.reserve).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ambito: AmbitoLimiteVerificacion.AUTENTICACION_WORKER,
        clave: WORKER_AUTHORIZATION_ATTEMPTS_KEY,
        limite: WORKER_AUTHORIZATION_ATTEMPT_LIMIT,
        ventanaMs: WORKER_AUTHORIZATION_WINDOW_MS,
      }),
    );
    expect(stubs.run).not.toHaveBeenCalled();
    expect((await post(createRequest({}, "Bearer intento-distinto"))).status).toBe(429);
    expect(stubs.reserve.mock.calls[1][0].clave).toBe(stubs.reserve.mock.calls[0][0].clave);
    expect((await post(createRequest({}, `Bearer ${secret}`))).status).toBe(200);
    expect(stubs.reserve).toHaveBeenCalledTimes(2);
  });

  it("sin clave maestra no crea un acceso interno degradado", async () => {
    stubs.crypto.mockReturnValue(undefined);
    expect((await post(createRequest({}, `Bearer ${secret}`))).status).toBe(503);
    expect(stubs.run).not.toHaveBeenCalled();
    expect(stubs.reserve).not.toHaveBeenCalled();
  });

  it("autoriza el lote y devuelve exclusivamente contadores", async () => {
    const response = await post(createRequest({ limite: 2 }, `Bearer ${secret}`));
    expect(response.status).toBe(200);
    expect(stubs.run).toHaveBeenCalledExactlyOnceWith({ limite: 2 });
    expect(await response.json()).toEqual(summary);
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
  });

  it("sin autorización o con datos inválidos no ejecuta ningún trabajo", async () => {
    expect((await post(createRequest({ limite: 2 }))).status).toBe(401);
    expect((await post(createRequest({ limite: 2, url: "https://ajeno.test" }, `Bearer ${secret}`))).status).toBe(400);
    expect(stubs.run).not.toHaveBeenCalled();
  });

  it("sin secreto falla cerrado al inicializar la composición", async () => {
    vi.resetModules();
    stubs.config.mockReturnValue(undefined);
    const unavailablePost = (await import("@/app/api/interno/verificacion/mantenimiento/route")).POST;
    expect((await unavailablePost(createRequest({}, `Bearer ${secret}`))).status).toBe(503);
    expect(stubs.run).not.toHaveBeenCalled();
  });
});
