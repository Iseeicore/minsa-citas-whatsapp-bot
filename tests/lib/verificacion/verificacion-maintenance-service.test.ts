import { VERIFICACION_MAX_MAINTENANCE_BATCH_SIZE, VERIFICACION_PURGE_BATCH_SIZE } from "@/lib/constants/limits/verificacion";
import { VerificacionConfigErrorCode } from "@/lib/enums/verificacion/verificacion-config-error-code";
import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import { VerificacionRetentionStatus } from "@/lib/enums/verificacion/verificacion-retention-status";
import type {
  VerificacionMaintenanceServiceDependencies,
  VerificacionCleanupSummary,
} from "@/lib/types/verificacion/verificacion-maintenance.types";
import { createVerificacionMaintenanceService } from "@/lib/verificacion/verificacion-maintenance-service";
import { describe, expect, it, vi } from "vitest";

const cleanupSummary: VerificacionCleanupSummary = {
  vencidas: 2,
  purgadas: 1,
  eliminadas: 3,
  entradasEliminadas: 4,
  entradasVencidasSinAtender: 0,
  mensajesEnmascarados: 0,
  erroresLimpieza: 0,
  retencionConfigurada: true,
};

function createMaintenanceFixture() {
  const clean = vi.fn<VerificacionMaintenanceServiceDependencies["cleanVerificacionSolicitudes"]>().mockResolvedValue(cleanupSummary);
  const drain = vi
    .fn<VerificacionMaintenanceServiceDependencies["drainEntradasDurables"]>()
    .mockResolvedValue({ entradasProcesadas: 2, entradasFallidas: 0 });
  const mask = vi
    .fn<VerificacionMaintenanceServiceDependencies["maskHistoricalMensajes"]>()
    .mockResolvedValue({ mensajesEnmascarados: 1, historicoCompletado: true });
  const findRetention = vi
    .fn<VerificacionMaintenanceServiceDependencies["findRetention"]>()
    .mockReturnValue({ status: VerificacionRetentionStatus.VALID, milliseconds: 86_400_000 });
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const service = createVerificacionMaintenanceService({
    cleanVerificacionSolicitudes: clean,
    drainEntradasDurables: drain,
    maskHistoricalMensajes: mask,
    findRetention,
    logger,
  });
  return { service, clean, drain, mask, findRetention, logger };
}

describe("orquestación del mantenimiento de verificaciones", () => {
  it("aplica la retención antes del drenado y conserva los campos del reporte", async () => {
    const fixture = createMaintenanceFixture();
    const summary = await fixture.service.runVerificacionMaintenance({ limite: 8 });
    expect(summary).toEqual({ ...cleanupSummary, entradasProcesadas: 2, entradasFallidas: 0, historicoCompletado: false });
    expect(fixture.clean).toHaveBeenCalledExactlyOnceWith({
      limiteExpiracion: 8,
      limitePurga: VERIFICACION_PURGE_BATCH_SIZE,
      retencionMs: 86_400_000,
    });
    expect(fixture.drain).toHaveBeenCalledExactlyOnceWith();
    expect(fixture.clean.mock.invocationCallOrder[0]).toBeLessThan(fixture.drain.mock.invocationCallOrder[0]);
    expect(fixture.logger.info).toHaveBeenCalledExactlyOnceWith("verificacion.mantenimiento", summary);
  });

  it("continúa venciendo y drenando cuando no hay una retención configurada", async () => {
    const fixture = createMaintenanceFixture();
    fixture.findRetention.mockReturnValue({ status: VerificacionRetentionStatus.ABSENT });
    await fixture.service.runVerificacionMaintenance({ limite: 1 });
    expect(fixture.clean).toHaveBeenCalledExactlyOnceWith({
      limiteExpiracion: 1,
      limitePurga: VERIFICACION_PURGE_BATCH_SIZE,
      retencionMs: undefined,
    });
    expect(fixture.drain).toHaveBeenCalledOnce();
  });

  it.each([0, -1, 0.5, Number.NaN, Infinity, VERIFICACION_MAX_MAINTENANCE_BATCH_SIZE + 1])(
    "rechaza un lote inválido antes de acceder a los puertos: %s",
    async (limite) => {
      const fixture = createMaintenanceFixture();
      await expect(fixture.service.runVerificacionMaintenance({ limite })).rejects.toMatchObject({
        code: VerificacionContractErrorCode.MAINTENANCE_BATCH,
      });
      expect(fixture.clean).not.toHaveBeenCalled();
      expect(fixture.drain).not.toHaveBeenCalled();
    },
  );

  it("omite la eliminación con retención inválida y continúa el vencimiento y drenado", async () => {
    const fixture = createMaintenanceFixture();
    fixture.findRetention.mockReturnValue({ status: VerificacionRetentionStatus.INVALID, code: VerificacionConfigErrorCode.RETENTION });
    await fixture.service.runVerificacionMaintenance({ limite: 1 });
    expect(fixture.clean).toHaveBeenCalledWith({ limiteExpiracion: 1, limitePurga: VERIFICACION_PURGE_BATCH_SIZE, retencionMs: undefined });
    expect(fixture.drain).toHaveBeenCalledOnce();
    expect(fixture.logger.error).toHaveBeenCalledWith("verificacion.retencion_failed", { code: VerificacionConfigErrorCode.RETENTION });
  });

  it("propaga un error inesperado de configuración con su identidad", async () => {
    const fixture = createMaintenanceFixture();
    const configurationError = new TypeError("Fallo ficticio de programación");
    fixture.findRetention.mockImplementation(() => {
      throw configurationError;
    });
    await expect(fixture.service.runVerificacionMaintenance({ limite: 1 })).rejects.toBe(configurationError);
    expect(fixture.clean).not.toHaveBeenCalled();
  });

  it("ejecuta el histórico únicamente cuando se solicita explícitamente", async () => {
    const fixture = createMaintenanceFixture();
    await fixture.service.runVerificacionMaintenance({ limite: 1 });
    expect(fixture.mask).not.toHaveBeenCalled();
    expect(await fixture.service.runVerificacionMaintenance({ limite: 1, enmascararHistorico: true })).toMatchObject({
      mensajesEnmascarados: 1,
      historicoCompletado: true,
    });
    expect(fixture.mask).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("conserva el error de limpieza y evita procesar entradas después del fallo", async () => {
    const fixture = createMaintenanceFixture();
    const cleanupError = new TypeError("Fallo ficticio al limpiar");
    fixture.clean.mockRejectedValue(cleanupError);
    await expect(fixture.service.runVerificacionMaintenance({ limite: 1 })).rejects.toBe(cleanupError);
    expect(fixture.drain).not.toHaveBeenCalled();
    expect(fixture.logger.info).not.toHaveBeenCalled();
  });

  it("propaga el fallo de drenado sin publicar un reporte exitoso", async () => {
    const fixture = createMaintenanceFixture();
    const drainError = new TypeError("Fallo ficticio al drenar");
    fixture.drain.mockRejectedValue(drainError);
    await expect(fixture.service.runVerificacionMaintenance({ limite: 1 })).rejects.toBe(drainError);
    expect(fixture.logger.info).not.toHaveBeenCalled();
    expect(fixture.logger.warn).not.toHaveBeenCalled();
  });

  it("registra un error cuando quedan entradas pendientes fuera de retención", async () => {
    const fixture = createMaintenanceFixture();
    fixture.clean.mockResolvedValue({ ...cleanupSummary, entradasVencidasSinAtender: 2 });
    const summary = await fixture.service.runVerificacionMaintenance({ limite: 1 });
    expect(fixture.logger.error).toHaveBeenCalledExactlyOnceWith("verificacion.mantenimiento", summary);
    expect(fixture.logger.info).not.toHaveBeenCalled();
  });
});
