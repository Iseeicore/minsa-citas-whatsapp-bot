import { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";
import { mergeVerificacionMaintenanceCounts } from "@/lib/verificacion/verificacion-maintenance-counts";
import { describe, expect, it } from "vitest";

const currentSummary = {
  vencidas: 1,
  purgadas: 2,
  eliminadas: 3,
  entradasEliminadas: 4,
  entradasVencidasSinAtender: 5,
  erroresLimpieza: 6,
  mensajesEnmascarados: 7,
  retencionConfigurada: true,
};

describe("suma de conteos de mantenimiento", () => {
  it("suma todas las claves de limpieza sin incorporar claves del drenado ni mutar las entradas", () => {
    const previousSummary = structuredClone(currentSummary);
    const additional = {
      vencidas: 7,
      purgadas: 6,
      eliminadas: 5,
      entradasEliminadas: 4,
      entradasVencidasSinAtender: 3,
      erroresLimpieza: 2,
      mensajesEnmascarados: 1,
      [VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS]: 99,
    };
    const previousAdditional = structuredClone(additional);

    const summary = mergeVerificacionMaintenanceCounts(currentSummary, additional);

    expect(summary).toEqual({
      vencidas: 8,
      purgadas: 8,
      eliminadas: 8,
      entradasEliminadas: 8,
      entradasVencidasSinAtender: 8,
      erroresLimpieza: 8,
      mensajesEnmascarados: 8,
      retencionConfigurada: true,
    });
    expect(currentSummary).toEqual(previousSummary);
    expect(additional).toEqual(previousAdditional);
  });

  it("conserva los conteos y la política cuando no hay incrementos", () => {
    expect(mergeVerificacionMaintenanceCounts(currentSummary, {})).toEqual(currentSummary);
  });
});
