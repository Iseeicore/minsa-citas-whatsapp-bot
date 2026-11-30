import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import type { VerificacionInicioExchange } from "@/lib/types/verificacion/portal-verificacion-store.types";
import type { PortalVerificacionServiceDeps } from "@/lib/types/verificacion/portal/portal-verificacion.types";
import type {
  SolicitudVerificacion,
  SolicitudVerificacionMutationOutcome,
  SolicitudVerificacionTransition,
} from "@/lib/types/verificacion/solicitud-verificacion.types";
import { createRetornoPortalService } from "@/lib/verificacion/retorno-portal-service";
import { getSolicitudCustodiaChanges, getSolicitudStateAfterEvent } from "@/lib/verificacion/solicitud-verificacion-transitions";
import { createVerificacionCryptoFixture, generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";
import { expect, vi } from "vitest";

export const TOKEN_INICIO_PORTAL = Buffer.alloc(32, 11).toString("base64url");
type PortalFixtureState = { fila: SolicitudVerificacion; habilitado: boolean; hashSesionCanjeada: string | null };

function createPortalTokenGenerator() {
  const tokens = new Map<string, string>();
  return {
    generateToken: vi.fn(() => {
      const generated = generateVerificacionTokenFixture();
      tokens.set(generated.hash, generated.token);
      return generated;
    }),
    findTokenByHash: (hash: string | null): string => {
      const token = hash ? tokens.get(hash) : undefined;
      return token ?? expect.fail("Token de prueba no encontrado para la huella solicitada.");
    },
  };
}

function createPortalStoreFixture(state: PortalFixtureState, now: () => Date) {
  const transition = vi.fn(async (input: SolicitudVerificacionTransition): Promise<SolicitudVerificacionMutationOutcome> => {
    if (input.versionFila !== state.fila.versionFila || input.estado !== state.fila.estado)
      return { tipo: VerificacionSolicitudOutcome.CONFLICT };
    const targetState = getSolicitudStateAfterEvent(input.estado, input.evento);
    if (!targetState) return { tipo: VerificacionSolicitudOutcome.NOT_ALLOWED };
    state.fila = {
      ...state.fila,
      ...getSolicitudCustodiaChanges(input.cambios, targetState),
      estado: targetState,
      versionFila: state.fila.versionFila + 1,
    };
    return { tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: structuredClone(state.fila) };
  });
  return {
    transition,
    solicitudStore: {
      createSolicitudVerificacion: vi.fn(),
      findSolicitudById: vi.fn(async () => structuredClone(state.fila)),
      applySolicitudTransition: transition,
      purgeSolicitudCustodia: vi.fn(),
    },
    portalStore: {
      findSolicitudByInicioHash: vi.fn(async (hash: string) =>
        hash === state.fila.hashTokenInicio ? structuredClone(state.fila) : undefined,
      ),
      findSolicitudBySesionHash: vi.fn(async (hash: string) =>
        hash === state.fila.hashSesionWeb ? structuredClone(state.fila) : undefined,
      ),
      exchangeInicioTokenForSesionWeb: vi.fn(async (input: VerificacionInicioExchange): Promise<SolicitudVerificacionMutationOutcome> => {
        if (state.fila.hashSesionWeb) return { tipo: VerificacionSolicitudOutcome.CONFLICT };
        state.hashSesionCanjeada = input.hashSesionWeb;
        state.fila = {
          ...state.fila,
          hashSesionWeb: input.hashSesionWeb,
          sesionWebCreadaEn: now(),
          versionFila: state.fila.versionFila + 1,
        };
        return { tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: structuredClone(state.fila) };
      }),
    },
  };
}

export function createPortalFixture() {
  let currentDate = new Date("2026-11-26T20:00:00Z");
  const now = () => currentDate;
  const { generateToken, findTokenByHash } = createPortalTokenGenerator();
  const crypto = createVerificacionCryptoFixture();
  const state: PortalFixtureState = {
    habilitado: true,
    hashSesionCanjeada: null,
    fila: createSolicitudVerificacionFixture({
      id: "00000000-0000-4000-8000-000000000001",
      waId: "51987654321",
      operacionId: "00000000-0000-4000-8000-000000000002",
      hashTokenInicio: crypto.hashVerificacionToken(TOKEN_INICIO_PORTAL),
    }),
  };
  const { transition, solicitudStore, portalStore } = createPortalStoreFixture(state, now);
  const config = {
    origen: "https://responde.example.test",
    clave: Buffer.alloc(32, 9),
    telefonoWhatsapp: "51999000111",
    cookieSegura: true,
    urlRegistro: "https://digital.example.test/login",
  };
  const numeroWhatsappStore = { findNumeroByWhatsappEmisor: vi.fn().mockResolvedValue("51911222333") };
  const retornoService = createRetornoPortalService({ custody: crypto, crypto, numeroWhatsappStore, config, now });
  const dependencies: PortalVerificacionServiceDeps = {
    solicitudStore,
    portalStore,
    config,
    custody: crypto,
    isEnabled: () => state.habilitado,
    now,
    generateSecureToken: generateToken,
    validateDocumento: vi.fn().mockResolvedValue({ status: ValidateUserStatus.VALID, twofaId: "desafio-ficticio" }),
    verifyCodigo: vi.fn().mockResolvedValue({ status: VerifyCodeStatus.VERIFIED, token: "credencial-ficticia" }),
    retornoService,
    crypto,
  };
  return {
    dependencies,
    crypto,
    numeroWhatsappStore,
    retornoService,
    state,
    transition,
    setCurrentDate: (date: Date) => {
      currentDate = date;
    },
    tokenSesion: () => findTokenByHash(state.fila.hashSesionWeb ?? state.hashSesionCanjeada),
    nonceVinculo: () => findTokenByHash(state.fila.hashNonceVinculo),
  };
}
