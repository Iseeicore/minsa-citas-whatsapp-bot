import { findVerificacionWorkerConfig } from "@/lib/config/verificacion-worker";
import { describe, expect, it } from "vitest";

const secret = "worker-servidor-0123456789abcdef0123456789";

describe("configuración del mantenimiento interno", () => {
  it("exige únicamente el secreto del servidor y utiliza un presupuesto técnico fijo", () => {
    expect(findVerificacionWorkerConfig({})).toBeUndefined();
    expect(findVerificacionWorkerConfig({ WEB_VERIFICATION_WORKER_SECRET: secret })).toEqual({ secret: secret, jobTimeoutMs: 50_000 });
  });

  it.each(["corto", " ".repeat(32), "a".repeat(257), `${secret}\n`])("rechaza secretos inválidos sin normalizarlos: %s", (value) => {
    expect(findVerificacionWorkerConfig({ WEB_VERIFICATION_WORKER_SECRET: value })).toBeUndefined();
  });

  it.each(["0", "-1", "1.5", "50001", "NaN"])("no valida ni consume el parámetro CLI de transporte: %s", (timeout) => {
    expect(findVerificacionWorkerConfig({ WEB_VERIFICATION_WORKER_SECRET: secret, WEB_VERIFICATION_WORKER_TIMEOUT_MS: timeout })).toEqual({
      secret: secret,
      jobTimeoutMs: 50_000,
    });
  });
});
