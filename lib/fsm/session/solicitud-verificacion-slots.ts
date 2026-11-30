import { SOLICITUD_VERIFICACION_SLOT_KEYS } from "@/lib/constants/verificacion/enlace";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import type { Session } from "@/lib/fsm/core/types";
import type { SolicitudVerificacionReference } from "@/lib/types/verificacion/verificacion-web-service.types";
import { isEnumMember } from "@/lib/utils/type-guards";
import { isValidVerificacionGeneracion } from "@/lib/verificacion/solicitud-generacion-dto";
import { verificacionIdSchema } from "@/lib/verificacion/solicitud-id-dto";

export function omitSolicitudVerificacionSlots(slots: Session["slots"]): Session["slots"] {
  const nextSlots = { ...slots };
  for (const slotKey of SOLICITUD_VERIFICACION_SLOT_KEYS) delete nextSlots[slotKey];
  return nextSlots;
}

export function getSolicitudVerificacionReference(session: Session, waId: string): SolicitudVerificacionReference | undefined {
  const solicitudId = verificacionIdSchema.safeParse(session.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID]);
  const operationId = verificacionIdSchema.safeParse(session.slots[SlotKey.CITA_VERIFICACION_OPERACION_ID]);
  const proposito = session.slots[SlotKey.CITA_VERIFICACION_PROPOSITO];
  const generacion = session.slots[SlotKey.CITA_VERIFICACION_GENERACION];
  if (
    !solicitudId.success ||
    !operationId.success ||
    !isEnumMember(PropositoVerificacion, proposito) ||
    !isValidVerificacionGeneracion(generacion)
  )
    return undefined;
  return { solicitudId: solicitudId.data, operacionId: operationId.data, proposito, generacion, waId };
}
