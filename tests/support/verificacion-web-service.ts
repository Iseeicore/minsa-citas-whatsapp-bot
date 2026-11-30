import { VERIFICACION_LINK_TTL_MS } from "@/lib/constants/limits/verificacion";
import { SessionState } from "@/lib/enums/session-state";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { SolicitudVerificacion, SolicitudVerificacionStore } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { createVerificacionWebService } from "@/lib/verificacion/verificacion-web-service";
import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";
import { vi } from "vitest";

export const SOLICITUD_ID = "00000000-0000-4000-8000-000000000001";

export const OPERACION_ID = "00000000-0000-4000-8000-000000000002";

export const NOW = new Date("2026-11-26T12:00:00.000Z");

export const TOKEN = generateVerificacionTokenFixture(() => Buffer.alloc(32, 13));

export const ENTRADA = {
  waId: "chat-opaco-prueba",

  proposito: PropositoVerificacion.CITA,

  estadoReanudacion: SessionState.CITA_UBIGEO_PENDING,
};

export const SOLICITUD: SolicitudVerificacion = createSolicitudVerificacionFixture({
  ...ENTRADA,

  id: SOLICITUD_ID,

  operacionId: OPERACION_ID,

  generacion: 1,

  versionFila: 7,

  estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO,

  hashTokenInicio: TOKEN.hash,

  twofaId: "desafio-protegido",

  documentoCifrado: "documento-protegido",

  venceEn: new Date(NOW.getTime() + VERIFICACION_LINK_TTL_MS),

  fechaCreacion: NOW,

  fechaModificacion: NOW,

  usuarioCreacion: "sistema:bot",

  usuarioModificacion: "sistema:bot",
});

export const REFERENCIA = {
  solicitudId: SOLICITUD_ID,

  waId: SOLICITUD.waId,

  proposito: SOLICITUD.proposito,

  operacionId: OPERACION_ID,

  generacion: 1,
};

export function createVerificacionServiceFixture() {
  const solicitudStore = {
    createSolicitudVerificacion: vi
      .fn<SolicitudVerificacionStore["createSolicitudVerificacion"]>()
      .mockImplementation(async (entrada) => ({ ...SOLICITUD, ...entrada })),

    findSolicitudById: vi.fn<SolicitudVerificacionStore["findSolicitudById"]>().mockResolvedValue(SOLICITUD),

    applySolicitudTransition: vi

      .fn<SolicitudVerificacionStore["applySolicitudTransition"]>()

      .mockResolvedValue({ tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: SOLICITUD }),

    purgeSolicitudCustodia: vi.fn<SolicitudVerificacionStore["purgeSolicitudCustodia"]>(),
  };

  const dependencies = {
    solicitudStore,

    getConfig: vi.fn<() => { urlPublica: string } | undefined>().mockReturnValue({ urlPublica: "https://responde.example.test" }),

    now: vi.fn(() => new Date(NOW)),

    createId: vi.fn<() => string>().mockReturnValueOnce(SOLICITUD_ID).mockReturnValue(OPERACION_ID),

    createToken: vi.fn(() => TOKEN),

    limitStore: { reserveVerificacionAttempt: vi.fn().mockResolvedValue({ permitido: true, reintentarEn: new Date(NOW) }) },
  };

  return { service: createVerificacionWebService(dependencies), dependencies, solicitudStore };
}
