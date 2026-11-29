import { mapErrorCause } from "@/lib/db/error-cause";
import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { SessionState } from "@/lib/enums/session-state";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { createVerificacionCryptoFixture, generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createVinculoServiceFixture } from "@/tests/support/vinculo-verificacion";
import { createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";
import { describe, expect, it } from "vitest";

const TOKEN = generateVerificacionTokenFixture(() => Buffer.alloc(32, 7));
const CUSTODIA = createVerificacionCryptoFixture(Buffer.alloc(32, 2));
const ENTRADA = {
  solicitudId: "solicitud-vinculo",
  waId: "chat-original",
  operacionId: "operacion-vinculo",
  proposito: PropositoVerificacion.CITA,
  generacion: 2,
  nonce: TOKEN.token,
};
const SOLICITUD: SolicitudVerificacion = createSolicitudVerificacionFixture({
  id: ENTRADA.solicitudId,
  waId: ENTRADA.waId,
  operacionId: ENTRADA.operacionId,
  proposito: ENTRADA.proposito,
  generacion: ENTRADA.generacion,
  versionFila: 5,
  estado: EstadoSolicitudVerificacion.COMPLETADA,
  estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI,
  hashTokenInicio: "a".repeat(64),
  hashSesionWeb: "b".repeat(64),
  sesionWebCreadaEn: new Date("2026-11-26T20:00:00Z"),
  nonceVinculoCifrado: "nonce-protegido",
  hashNonceVinculo: TOKEN.hash,
  venceVinculoEn: new Date("2030-01-01"),
  tipoDocumento: TipoDocumento.DNI,
  documentoCifrado: CUSTODIA.encryptDatoProtegido("12345678", {
    solicitudId: ENTRADA.solicitudId,
    tipo: VerificacionProtectedDatoKind.DOCUMENTO,
  }),
  bearerCifrado: CUSTODIA.encryptDatoProtegido("credencial-ficticia", {
    solicitudId: ENTRADA.solicitudId,
    tipo: VerificacionProtectedDatoKind.BEARER,
  }),
  credencialVenceEn: new Date("2030-01-01"),
  venceEn: new Date("2030-01-01"),
  completadaEn: new Date("2026-11-26T20:00:00Z"),
  fechaCreacion: new Date("2026-11-26T20:00:00Z"),
  fechaModificacion: new Date("2026-11-26T20:00:00Z"),
  usuarioCreacion: "sistema:bot",
  usuarioModificacion: "sistema:bot",
});

describe("vinculación de la identidad con el chat original", () => {
  it("no consume el nonce cuando se agota el límite compartido del remitente", async () => {
    const { service, confirmVinculo, dniStore, limitStore } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);
    limitStore.reserveVerificacionAttempt.mockResolvedValue({ permitido: false, reintentarEn: new Date("2026-11-26T20:00:00Z") });

    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({ tipo: VerificacionVinculoOutcome.UNAVAILABLE });
    expect(confirmVinculo).not.toHaveBeenCalled();
    expect(dniStore.save).not.toHaveBeenCalled();
  });

  it("falla cerrado cuando el control compartido no está disponible sin consumir la solicitud", async () => {
    const { service, confirmVinculo, limitStore } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);
    const causa = mapErrorCause(new TypeError("fallo técnico simulado"));
    limitStore.reserveVerificacionAttempt.mockRejectedValue(new PersistenciaOperationError(PersistenciaErrorCode.UNAVAILABLE, causa));

    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({ tipo: VerificacionVinculoOutcome.UNAVAILABLE });
    expect(confirmVinculo).not.toHaveBeenCalled();
  });

  it("conserva los fallos de programación para no ocultarlos como indisponibilidad", async () => {
    const { service, confirmVinculo, limitStore } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);
    const error = new TypeError("fallo de programación simulado");
    limitStore.reserveVerificacionAttempt.mockRejectedValue(error);

    await expect(service.confirmVinculoVerificacion(ENTRADA)).rejects.toBe(error);
    expect(confirmVinculo).not.toHaveBeenCalled();
  });
  it("entrega el contexto únicamente después de la confirmación y guarda el documento en el chat autorizado", async () => {
    const { service, confirmVinculo, dniStore } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);

    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({
      tipo: VerificacionVinculoOutcome.BOUND,
      documento: "12345678",
      bearer: "credencial-ficticia",
    });
    expect(confirmVinculo).toHaveBeenCalledWith({
      solicitudId: ENTRADA.solicitudId,
      waId: ENTRADA.waId,
      operacionId: ENTRADA.operacionId,
      proposito: ENTRADA.proposito,
      generacion: 2,
      hashNonceVinculo: TOKEN.hash,
    });
    expect(dniStore.save).toHaveBeenCalledWith(ENTRADA.waId, "12345678");
    expect(confirmVinculo.mock.invocationCallOrder[0]).toBeLessThan(dniStore.save.mock.invocationCallOrder[0]);
    expect(JSON.stringify(confirmVinculo.mock.calls)).not.toContain(TOKEN.token);
  });

  it.each<Exclude<VerificacionSolicitudOutcome, VerificacionSolicitudOutcome.APPLIED>>([
    VerificacionSolicitudOutcome.NOT_FOUND,
    VerificacionSolicitudOutcome.NOT_ALLOWED,
    VerificacionSolicitudOutcome.EXPIRED,
    VerificacionSolicitudOutcome.CONFLICT,
  ])("rechaza %s sin asociar documentos", async (tipo) => {
    const { service, confirmVinculo, dniStore } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);
    confirmVinculo.mockResolvedValue({ tipo });

    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({ tipo: VerificacionVinculoOutcome.REJECTED });
    expect(dniStore.save).not.toHaveBeenCalled();
  });

  it("no consume el vínculo si falta la custodia configurada", async () => {
    const { service, confirmVinculo, getCustody } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);
    getCustody.mockReturnValue(undefined);

    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({ tipo: VerificacionVinculoOutcome.UNAVAILABLE });
    expect(confirmVinculo).not.toHaveBeenCalled();
  });

  it("rechaza un nonce que no sea base64url canónico antes de consultar", async () => {
    const { service, confirmVinculo } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);

    expect(await service.confirmVinculoVerificacion({ ...ENTRADA, nonce: "!".repeat(43) })).toEqual({
      tipo: VerificacionVinculoOutcome.REJECTED,
    });
    expect(confirmVinculo).not.toHaveBeenCalled();
  });

  it("no autentica si falla guardar el DNI y permite recuperar la solicitud completada", async () => {
    const { service, confirmVinculo, dniStore } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);
    dniStore.save.mockRejectedValueOnce(new Error("fallo simulado"));

    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({ tipo: VerificacionVinculoOutcome.UNAVAILABLE });
    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({
      tipo: VerificacionVinculoOutcome.BOUND,
      documento: "12345678",
      bearer: "credencial-ficticia",
    });
    expect(confirmVinculo).toHaveBeenCalledTimes(2);
    expect(dniStore.save).toHaveBeenCalledTimes(2);
  });

  it("no entrega una custodia purgada ni escribe el DNI", async () => {
    const { service, confirmVinculo, dniStore } = createVinculoServiceFixture(SOLICITUD, CUSTODIA);
    confirmVinculo.mockResolvedValue({
      tipo: VerificacionSolicitudOutcome.APPLIED,
      solicitud: { ...SOLICITUD, documentoCifrado: null, bearerCifrado: null, custodiaPurgadaEn: new Date("2026-11-26T20:00:00Z") },
    });

    expect(await service.confirmVinculoVerificacion(ENTRADA)).toEqual({ tipo: VerificacionVinculoOutcome.REJECTED });
    expect(dniStore.save).not.toHaveBeenCalled();
  });
});
