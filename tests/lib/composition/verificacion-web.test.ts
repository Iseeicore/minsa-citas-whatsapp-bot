import type { VerificacionLimitStore } from "@/lib/types/verificacion/limites-verificacion.types";
import type { SolicitudVerificacionStore } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const puertos = vi.hoisted(() => ({
  repositorio: {
    createSolicitudVerificacion: vi.fn<SolicitudVerificacionStore["createSolicitudVerificacion"]>(),
    findSolicitudById: vi.fn<SolicitudVerificacionStore["findSolicitudById"]>(),
    applySolicitudTransition: vi.fn<SolicitudVerificacionStore["applySolicitudTransition"]>(),
    purgeSolicitudCustodia: vi.fn<SolicitudVerificacionStore["purgeSolicitudCustodia"]>(),
  },
  reserveVerificacionAttempt: vi.fn<VerificacionLimitStore["reserveVerificacionAttempt"]>(),
}));

vi.mock("@/lib/verificacion/solicitud-verificacion-store", () => ({
  createPrismaSolicitudVerificacionStore: () => puertos.repositorio,
}));
vi.mock("@/lib/verificacion/limite-verificacion-store", () => ({
  createPrismaLimiteVerificacionStore: () => ({ reserveVerificacionAttempt: puertos.reserveVerificacionAttempt }),
}));

vi.mock("@/lib/composition/verificacion-crypto", async () => {
  const { createVerificacionCryptoFixture } = await import("@/tests/support/verificacion-crypto");
  const proveedor = createVerificacionCryptoFixture();
  return { requireVerificacionCryptoProvider: () => proveedor };
});
vi.mock("@/lib/config/verificacion-web", () => ({
  getWebVerificacionEmissionConfig: () =>
    process.env.WEB_VERIFICATION_ENABLED === "true" ? { urlPublica: "https://responde.example.test" } : undefined,
}));

import { getVerificacionWebService } from "@/lib/composition/verificacion-web";
import { SessionState } from "@/lib/enums/session-state";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";

const entrada = {
  waId: "AR.chat-original",
  proposito: PropositoVerificacion.CITA,
  estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
  vi.resetAllMocks();
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("MINSA_RESPONDE_PUBLIC_URL", "https://responde.example.test");
  vi.stubEnv("WEB_VERIFICATION_ENCRYPTION_KEY", Buffer.alloc(32, 42).toString("base64"));
  vi.stubEnv("WHATSAPP_PUBLIC_PHONE_NUMBER", "51999000111");
  vi.stubEnv("DATABASE_URL", "postgresql://unused.invalid/test");
  puertos.reserveVerificacionAttempt.mockResolvedValue({ permitido: true, reintentarEn: new Date("2026-11-27T12:00:00Z") });
  puertos.repositorio.createSolicitudVerificacion.mockImplementation(async (nueva) => ({
    ...createSolicitudVerificacionFixture(),
    ...nueva,
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("composición de emisión y cancelación", () => {
  it("entrega enlaces únicos que el repositorio reconoce por huella sin guardar el secreto", async () => {
    const servicio = getVerificacionWebService();
    const antes = Date.parse("2026-11-27T12:00:00Z");
    const primera = await servicio.issueVerificacionLink(entrada);
    const segunda = await servicio.issueVerificacionLink(entrada);
    expect(primera.tipo).toBe(VerificacionEmissionOutcome.ISSUED);
    expect(segunda.tipo).toBe(VerificacionEmissionOutcome.ISSUED);
    if (primera.tipo !== VerificacionEmissionOutcome.ISSUED || segunda.tipo !== VerificacionEmissionOutcome.ISSUED) return;
    expect(primera.url).not.toBe(segunda.url);
    const guardadas = puertos.repositorio.createSolicitudVerificacion.mock.calls.map(([solicitud]) => solicitud);
    expect(guardadas[0].id).not.toBe(guardadas[1].id);
    expect(guardadas[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(guardadas[0].venceEn.getTime()).toBeGreaterThan(antes);
    expect(guardadas[0].waId).toBe(entrada.waId);
    const token = new URL(primera.url).searchParams.get("v");
    if (!token) throw new Error("El enlace no incluye token de inicio.");
    expect(guardadas[0].hashTokenInicio).toBe(createVerificacionCryptoFixture().hashVerificacionToken(token));
    expect(JSON.stringify(guardadas)).not.toContain(token);
  });

  it("lee el flag al emitir y permite cancelar una solicitud propia aunque la emisión esté apagada", async () => {
    const fila = { ...createSolicitudVerificacionFixture(), waId: entrada.waId, estado: EstadoSolicitudVerificacion.CANCELADA };
    puertos.repositorio.findSolicitudById.mockResolvedValue(fila);
    const servicio = getVerificacionWebService();
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
    expect(await servicio.issueVerificacionLink(entrada)).toEqual({ tipo: VerificacionEmissionOutcome.UNAVAILABLE });
    expect(
      await servicio.cancelVerificacionRequest({
        solicitudId: fila.id,
        waId: fila.waId,
        operacionId: fila.operacionId,
        proposito: fila.proposito,
        generacion: fila.generacion,
      }),
    ).toBe(VerificacionSolicitudOutcome.APPLIED);
    expect(puertos.reserveVerificacionAttempt).not.toHaveBeenCalled();
    expect(puertos.repositorio.createSolicitudVerificacion).not.toHaveBeenCalled();
    expect(puertos.repositorio.applySolicitudTransition).not.toHaveBeenCalled();
  });

  it("no crea solicitudes si el límite compartido rechaza la emisión", async () => {
    puertos.reserveVerificacionAttempt.mockResolvedValue({ permitido: false, reintentarEn: new Date("2026-11-27T12:00:00Z") });
    expect(await getVerificacionWebService().issueVerificacionLink(entrada)).toEqual({
      tipo: VerificacionEmissionOutcome.UNAVAILABLE,
    });
    expect(puertos.reserveVerificacionAttempt).toHaveBeenCalledWith(expect.objectContaining({ clave: entrada.waId }));
    expect(puertos.repositorio.createSolicitudVerificacion).not.toHaveBeenCalled();
  });

  it("conserva el error de persistencia y no publica un enlace que no pudo custodiar", async () => {
    const error = new TypeError("fallo de persistencia simulado");
    puertos.repositorio.createSolicitudVerificacion.mockRejectedValue(error);
    await expect(getVerificacionWebService().issueVerificacionLink(entrada)).rejects.toBe(error);
  });
});
