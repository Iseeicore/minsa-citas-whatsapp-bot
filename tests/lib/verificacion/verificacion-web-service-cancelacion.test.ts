import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import {
  createVerificacionServiceFixture,
  ENTRADA,
  OPERACION_ID,
  REFERENCIA,
  SOLICITUD,
  SOLICITUD_ID,
} from "@/tests/support/verificacion-web-service";
import { describe, expect, it } from "vitest";

describe("cancelación de la verificación web", () => {
  it("usa el estado y la versión actuales sin exigir la versión antigua del chat", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);

    expect(solicitudStore.applySolicitudTransition).toHaveBeenCalledExactlyOnceWith({
      id: SOLICITUD_ID,

      waId: ENTRADA.waId,

      proposito: ENTRADA.proposito,

      operacionId: OPERACION_ID,

      generacion: 1,

      estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO,

      versionFila: SOLICITUD.versionFila,

      evento: SolicitudVerificacionEvent.CANCEL,
    });

    expect(solicitudStore.purgeSolicitudCustodia).not.toHaveBeenCalled();
  });

  it("no expone una solicitud ausente", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.findSolicitudById.mockResolvedValue(undefined);

    expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);

    expect(solicitudStore.applySolicitudTransition).not.toHaveBeenCalled();
  });

  it.each([{ id: "otra-solicitud" }, { waId: "otro-chat" }, { proposito: PropositoVerificacion.REFERENCIAS }])(
    "no cancela una solicitud fuera de su ámbito: %j",

    async (cambio) => {
      const { service, solicitudStore } = createVerificacionServiceFixture();

      solicitudStore.findSolicitudById.mockResolvedValue({ ...SOLICITUD, ...cambio });

      expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);

      expect(solicitudStore.applySolicitudTransition).not.toHaveBeenCalled();
    },
  );

  it.each([{ operacionId: "otra-operacion" }, { generacion: 2 }])("no cancela otro intento de la conversación: %j", async (cambio) => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.findSolicitudById.mockResolvedValue({ ...SOLICITUD, ...cambio });

    expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.CONFLICT);

    expect(solicitudStore.applySolicitudTransition).not.toHaveBeenCalled();
  });

  it.each([
    EstadoSolicitudVerificacion.CANCELADA,
    EstadoSolicitudVerificacion.VENCIDA,
    EstadoSolicitudVerificacion.REEMPLAZADA,
    EstadoSolicitudVerificacion.BLOQUEADA,
  ])(
    "repetir el cierre de %s es idempotente",

    async (estado) => {
      const { service, solicitudStore } = createVerificacionServiceFixture();

      solicitudStore.findSolicitudById.mockResolvedValue({ ...SOLICITUD, estado });

      expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);

      expect(solicitudStore.applySolicitudTransition).not.toHaveBeenCalled();
    },
  );

  it("no cancela una vinculación completada", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.findSolicitudById.mockResolvedValue({ ...SOLICITUD, estado: EstadoSolicitudVerificacion.COMPLETADA });

    expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.NOT_ALLOWED);

    expect(solicitudStore.applySolicitudTransition).not.toHaveBeenCalled();
  });

  it("cierra como vencida una solicitud caducada antes de confirmar la cancelación", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.applySolicitudTransition.mockResolvedValueOnce({ tipo: VerificacionSolicitudOutcome.EXPIRED });

    expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);

    expect(solicitudStore.applySolicitudTransition).toHaveBeenNthCalledWith(
      2,

      expect.objectContaining({
        id: SOLICITUD_ID,

        versionFila: SOLICITUD.versionFila,

        evento: SolicitudVerificacionEvent.EXPIRE,
      }),
    );
  });

  it.each([VerificacionSolicitudOutcome.CONFLICT, VerificacionSolicitudOutcome.NOT_ALLOWED] as const)(
    "conserva el resultado CAS %s",
    async (tipo) => {
      const { service, solicitudStore } = createVerificacionServiceFixture();

      solicitudStore.applySolicitudTransition.mockResolvedValue({ tipo });

      expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(tipo);

      expect(solicitudStore.applySolicitudTransition).toHaveBeenCalledTimes(1);
    },
  );

  it("considera efectiva la cancelación si la solicitud desapareció durante el CAS", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.applySolicitudTransition.mockResolvedValue({ tipo: VerificacionSolicitudOutcome.NOT_FOUND });

    expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);
  });

  it("no confirma el cierre si el intento cambia antes de vencerlo", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.applySolicitudTransition
      .mockResolvedValueOnce({ tipo: VerificacionSolicitudOutcome.EXPIRED })
      .mockResolvedValueOnce({ tipo: VerificacionSolicitudOutcome.CONFLICT });

    expect(await service.cancelVerificacionRequest(REFERENCIA)).toBe(VerificacionSolicitudOutcome.CONFLICT);
  });
});
