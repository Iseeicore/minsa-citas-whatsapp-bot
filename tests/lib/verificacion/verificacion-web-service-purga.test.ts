import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { NOW, createVerificacionServiceFixture, REFERENCIA, SOLICITUD } from "@/tests/support/verificacion-web-service";
import { describe, expect, it } from "vitest";

describe("purga posterior al checkpoint de identidad", () => {
  it("purga con la versión vigente únicamente una solicitud completada del mismo chat e intento", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    const completada = { ...SOLICITUD, estado: EstadoSolicitudVerificacion.COMPLETADA };

    solicitudStore.findSolicitudById.mockResolvedValue(completada);

    solicitudStore.purgeSolicitudCustodia.mockResolvedValue({ tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: completada });

    expect(await service.purgeCompletedVerificacionCustody(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);

    expect(solicitudStore.purgeSolicitudCustodia).toHaveBeenCalledExactlyOnceWith(completada);

    expect(solicitudStore.applySolicitudTransition).not.toHaveBeenCalled();
  });

  it.each([
    EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
    EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
    EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
  ])(
    "no purga una solicitud todavía en %s",

    async (estado) => {
      const { service, solicitudStore } = createVerificacionServiceFixture();

      solicitudStore.findSolicitudById.mockResolvedValue({ ...SOLICITUD, estado });

      expect(await service.purgeCompletedVerificacionCustody(REFERENCIA)).toBe(VerificacionSolicitudOutcome.NOT_ALLOWED);

      expect(solicitudStore.purgeSolicitudCustodia).not.toHaveBeenCalled();
    },
  );

  it.each([
    [{ waId: "otro-chat" }, VerificacionSolicitudOutcome.NOT_FOUND],

    [{ proposito: PropositoVerificacion.REFERENCIAS }, VerificacionSolicitudOutcome.NOT_FOUND],

    [{ operacionId: "otra-operacion" }, VerificacionSolicitudOutcome.CONFLICT],

    [{ generacion: 2 }, VerificacionSolicitudOutcome.CONFLICT],
  ] as const)("no purga custodia ajena o de otro intento: %j", async (cambio, esperado) => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.findSolicitudById.mockResolvedValue({ ...SOLICITUD, estado: EstadoSolicitudVerificacion.COMPLETADA, ...cambio });

    expect(await service.purgeCompletedVerificacionCustody(REFERENCIA)).toBe(esperado);

    expect(solicitudStore.purgeSolicitudCustodia).not.toHaveBeenCalled();
  });

  it("repetir una purga completada no vuelve a mutar la solicitud", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.findSolicitudById.mockResolvedValue({
      ...SOLICITUD,
      estado: EstadoSolicitudVerificacion.COMPLETADA,
      custodiaPurgadaEn: NOW,
    });

    expect(await service.purgeCompletedVerificacionCustody(REFERENCIA)).toBe(VerificacionSolicitudOutcome.APPLIED);

    expect(solicitudStore.purgeSolicitudCustodia).not.toHaveBeenCalled();
  });

  it("no oculta un conflicto de purga ni un error de persistencia", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.findSolicitudById.mockResolvedValue({ ...SOLICITUD, estado: EstadoSolicitudVerificacion.COMPLETADA });

    solicitudStore.purgeSolicitudCustodia.mockResolvedValueOnce({ tipo: VerificacionSolicitudOutcome.CONFLICT });

    expect(await service.purgeCompletedVerificacionCustody(REFERENCIA)).toBe(VerificacionSolicitudOutcome.CONFLICT);

    const error = new TypeError("fallo simulado al purgar");

    solicitudStore.purgeSolicitudCustodia.mockRejectedValueOnce(error);

    await expect(service.purgeCompletedVerificacionCustody(REFERENCIA)).rejects.toBe(error);
  });
});
