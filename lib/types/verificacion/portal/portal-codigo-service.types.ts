import type { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import type { PortalValidationCounter } from "@/lib/enums/verificacion/portal/portal-validation-counter";
import type { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import type {
  PortalVerificacionService,
  PortalVerificacionServiceDeps,
  PortalVerificacionView,
} from "@/lib/types/verificacion/portal/portal-verificacion.types";
import type { SolicitudVerificacion, SolicitudVerificacionChanges } from "@/lib/types/verificacion/solicitud-verificacion.types";

export type PortalAttemptReservation = {
  solicitud: SolicitudVerificacion;
  counter: PortalValidationCounter;
  limit: number;
  event: SolicitudVerificacionEvent;
};

interface PortalSolicitudActions {
  requireSolicitudBySesionToken(sesionToken: string): Promise<SolicitudVerificacion>;
  assertSolicitudState(solicitud: SolicitudVerificacion, expectedState: EstadoSolicitudVerificacion): void;
  reserveValidationAttempt(reservation: PortalAttemptReservation): Promise<SolicitudVerificacion>;
  assertReservaUnchanged(sesionToken: string, reservation: SolicitudVerificacion): Promise<void>;
  transitionSolicitudWithVersion(
    solicitud: SolicitudVerificacion,
    event: SolicitudVerificacionEvent,
    changes?: SolicitudVerificacionChanges,
  ): Promise<SolicitudVerificacion>;
  getSolicitudVista(solicitud: SolicitudVerificacion, sesionToken: string): Promise<PortalVerificacionView>;
}

export type PortalCodigoService = Pick<PortalVerificacionService, "verifyCodigoIdentidad" | "resendCodigoIdentidad">;
export type PortalCodigoServiceDeps = Pick<
  PortalVerificacionServiceDeps,
  "now" | "generateSecureToken" | "custody" | "validateDocumento" | "verifyCodigo"
> & { solicitudes: PortalSolicitudActions };
