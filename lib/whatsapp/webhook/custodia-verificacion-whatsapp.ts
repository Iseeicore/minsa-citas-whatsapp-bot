import { VERIFICACION_VINCULO_MESSAGE_PATTERN } from "@/lib/constants/regex/verificacion";
import { mapErrorCause } from "@/lib/db/error-cause";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { slotText } from "@/lib/fsm/core/slot-readers";
import { getSolicitudVerificacionReference } from "@/lib/fsm/session/solicitud-verificacion-slots";
import { logger } from "@/lib/observability/logger";
import type { CustodiaVerificacionWhatsappDependencies } from "@/lib/types/verificacion/custodia-verificacion-whatsapp.types";
import type { SolicitudVerificacionReference } from "@/lib/types/verificacion/verificacion-web-service.types";

async function captureSolicitudBeforeVinculo(
  dependencies: CustodiaVerificacionWhatsappDependencies,
  waId: string,
  state: string,
  text?: string,
): Promise<SolicitudVerificacionReference | undefined> {
  if (state !== SessionState.CITA_AWAITING_WEB_VERIFICATION || !VERIFICACION_VINCULO_MESSAGE_PATTERN.test(text ?? "")) return undefined;
  return getSolicitudVerificacionReference(await dependencies.getSession(waId), waId);
}

async function purgeCustodiaAfterCheckpoint(
  dependencies: CustodiaVerificacionWhatsappDependencies,
  solicitudReference: SolicitudVerificacionReference | undefined,
): Promise<void> {
  if (!solicitudReference) return;
  try {
    await dependencies.assertDurableEntry();
    const session = await dependencies.getSession(solicitudReference.waId);
    if (session.state === SessionState.CITA_AWAITING_WEB_VERIFICATION) return;
    if (!slotText(session.slots, SlotKey.CITA_BEARER) || !slotText(session.slots, SlotKey.CITA_DNI)) return;
    const purgeOutcome = await dependencies.purgeCompletedVerificacionCustody(solicitudReference);
    if (purgeOutcome === VerificacionSolicitudOutcome.APPLIED)
      logger.info("verificacion.custodia_purgada", { solicitudId: solicitudReference.solicitudId });
    else logger.error("verificacion.purge_failed", { solicitudId: solicitudReference.solicitudId, resultado: purgeOutcome });
  } catch (error) {
    logger.error("verificacion.purge_failed", {
      solicitudId: solicitudReference.solicitudId,
      diagnostico: mapErrorCause(error).getDiagnostic(),
    });
  }
}

export function createCustodiaVerificacionWhatsapp(dependencies: CustodiaVerificacionWhatsappDependencies) {
  return {
    captureSolicitudBeforeVinculo: (waId: string, state: string, text?: string) =>
      captureSolicitudBeforeVinculo(dependencies, waId, state, text),
    purgeCustodiaAfterCheckpoint: (solicitudReference: SolicitudVerificacionReference | undefined) =>
      purgeCustodiaAfterCheckpoint(dependencies, solicitudReference),
  };
}
