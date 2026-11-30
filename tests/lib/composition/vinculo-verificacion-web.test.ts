import type { VerificacionLimitStore } from "@/lib/types/verificacion/limites-verificacion.types";
import type { VinculoVerificacionStore } from "@/lib/types/verificacion/vinculo-verificacion-store.types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const puertos = vi.hoisted(() => ({
  confirmVinculo: vi.fn<VinculoVerificacionStore["confirmVinculo"]>(),
  reserveVerificacionAttempt: vi.fn<VerificacionLimitStore["reserveVerificacionAttempt"]>(),
  save: vi.fn<(waId: string, documento: string) => Promise<void>>(),
}));

vi.mock("@/lib/verificacion/vinculo-verificacion-store", () => ({
  createPrismaVinculoVerificacionStore: () => ({ confirmVinculo: puertos.confirmVinculo }),
}));
vi.mock("@/lib/verificacion/limite-verificacion-store", () => ({
  createPrismaLimiteVerificacionStore: () => ({ reserveVerificacionAttempt: puertos.reserveVerificacionAttempt }),
}));
vi.mock("@/lib/composition/stores", () => ({ getDniVerificadoStore: () => ({ save: puertos.save }) }));

vi.mock("@/lib/composition/verificacion-crypto", async () => {
  const { createVerificacionCryptoFixture } = await import("@/tests/support/verificacion-crypto");
  const proveedor = createVerificacionCryptoFixture(Buffer.alloc(32, 31));
  return { findVerificacionCryptoProvider: () => proveedor, requireVerificacionCryptoProvider: () => proveedor };
});

import { getVinculoVerificacionService } from "@/lib/composition/vinculo-verificacion-web";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { VerificacionProtectedDatoKind as Dato } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import { createVerificacionCryptoFixture, generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";

const clave = Buffer.alloc(32, 31);
const nonce = generateVerificacionTokenFixture();

function createVinculoServiceFixture() {
  const fila = createSolicitudVerificacionFixture();
  fila.estado = EstadoSolicitudVerificacion.COMPLETADA;
  const custodia = createVerificacionCryptoFixture(clave);
  fila.documentoCifrado = custodia.encryptDatoProtegido("12345678", { solicitudId: fila.id, tipo: Dato.DOCUMENTO });
  fila.bearerCifrado = custodia.encryptDatoProtegido("credencial-ficticia", { solicitudId: fila.id, tipo: Dato.BEARER });
  puertos.confirmVinculo.mockResolvedValue({ tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: fila });
  return {
    solicitudId: fila.id,
    waId: fila.waId,
    operacionId: fila.operacionId,
    proposito: fila.proposito,
    generacion: fila.generacion,
    nonce: nonce.token,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WEB_VERIFICATION_ENCRYPTION_KEY", clave.toString("base64"));
  puertos.reserveVerificacionAttempt.mockResolvedValue({ permitido: true, reintentarEn: new Date("2026-11-27T12:00:00Z") });
  puertos.save.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllEnvs());

describe("composición de la vinculación segura", () => {
  it("conecta la custodia real y el almacén sólo después del CAS autorizado", async () => {
    const entrada = createVinculoServiceFixture();
    expect(await getVinculoVerificacionService().confirmVinculoVerificacion(entrada)).toEqual({
      tipo: VerificacionVinculoOutcome.BOUND,
      documento: "12345678",
      bearer: "credencial-ficticia",
    });
    expect(puertos.confirmVinculo).toHaveBeenCalledWith(expect.objectContaining({ waId: entrada.waId, hashNonceVinculo: nonce.hash }));
    expect(puertos.save).toHaveBeenCalledExactlyOnceWith(entrada.waId, "12345678");
    expect(puertos.confirmVinculo.mock.invocationCallOrder[0]).toBeLessThan(puertos.save.mock.invocationCallOrder[0]);
  });

  it("conserva el proveedor compuesto aunque cambie el entorno después del arranque", async () => {
    const entrada = createVinculoServiceFixture();
    const servicio = getVinculoVerificacionService();
    vi.stubEnv("WEB_VERIFICATION_ENCRYPTION_KEY", "");
    expect(await servicio.confirmVinculoVerificacion(entrada)).toMatchObject({ tipo: VerificacionVinculoOutcome.BOUND });
    expect(puertos.reserveVerificacionAttempt).toHaveBeenCalledOnce();
    expect(puertos.confirmVinculo).toHaveBeenCalledOnce();
    expect(puertos.save).toHaveBeenCalledOnce();
  });

  it("el límite compartido impide asociar un documento aunque la custodia esté configurada", async () => {
    const entrada = createVinculoServiceFixture();
    puertos.reserveVerificacionAttempt.mockResolvedValue({ permitido: false, reintentarEn: new Date("2026-11-27T12:00:00Z") });
    expect(await getVinculoVerificacionService().confirmVinculoVerificacion(entrada)).toEqual({
      tipo: VerificacionVinculoOutcome.UNAVAILABLE,
    });
    expect(puertos.confirmVinculo).not.toHaveBeenCalled();
    expect(puertos.save).not.toHaveBeenCalled();
  });
});
