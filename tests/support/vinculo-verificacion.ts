import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import type { QueryEffect, Session } from "@/lib/fsm/core/types";
import type { VerificacionLimitStore } from "@/lib/types/verificacion/limites-verificacion.types";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type { VinculoVerificacionStore } from "@/lib/types/verificacion/vinculo-verificacion-store.types";
import { createVinculoVerificacionService } from "@/lib/verificacion/vinculo-verificacion-service";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";
import { createVerificacionQueryFixture } from "@/tests/support/consulta-verificacion-web";
import { vi } from "vitest";

export function createVinculoServiceFixture(
  solicitud: SolicitudVerificacion = createSolicitudVerificacionFixture(),
  custody = createVerificacionCryptoFixture(),
) {
  const confirmVinculo = vi
    .fn<VinculoVerificacionStore["confirmVinculo"]>()
    .mockResolvedValue({ tipo: VerificacionSolicitudOutcome.APPLIED, solicitud });
  const dniStore = { save: vi.fn(async () => undefined) };
  const getCustody = vi.fn<() => typeof custody | undefined>(() => custody);
  const limitStore = {
    reserveVerificacionAttempt: vi
      .fn<VerificacionLimitStore["reserveVerificacionAttempt"]>()
      .mockResolvedValue({ permitido: true, reintentarEn: new Date("2026-11-26T20:00:00Z") }),
  };
  return {
    service: createVinculoVerificacionService({
      vinculoStore: { confirmVinculo },
      dniStore,
      getCustody,
      limitStore,
      hashToken: (token) => custody.hashVerificacionToken(token),
    }),
    confirmVinculo,
    dniStore,
    getCustody,
    limitStore,
  };
}

export function createVinculoQueryFixture(session: Session, query: QueryEffect, sender: string) {
  const { service } = createVinculoServiceFixture();
  const confirmVinculoVerificacion = vi
    .spyOn(service, "confirmVinculoVerificacion")
    .mockResolvedValue({ tipo: VerificacionVinculoOutcome.REJECTED });
  const verificacionService = {
    issueVerificacionLink: vi.fn(),
    cancelVerificacionRequest: vi.fn(),
    purgeCompletedVerificacionCustody: vi.fn(),
  };
  return {
    resolve: (currentSession = session) =>
      createVerificacionQueryFixture(verificacionService, service)
        .resolveVerificacionQuery(query, currentSession, sender)
        .then((result) => result.resultado),
    vinculo: { confirmVinculoVerificacion },
  };
}
