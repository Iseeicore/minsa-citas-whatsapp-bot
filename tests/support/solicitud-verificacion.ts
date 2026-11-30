import { SessionState } from "@/lib/enums/session-state";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { PrismaClient, type Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { vi, type Mock } from "vitest";

export function createSolicitudVerificacionFixture(changes: Partial<SolicitudVerificacion> = {}): SolicitudVerificacion {
  const now = new Date("2026-11-26T20:00:00Z");
  return {
    id: randomUUID(),
    waId: `prueba-${randomUUID()}`,
    proposito: PropositoVerificacion.CITA,
    operacionId: randomUUID(),
    generacion: 1,
    versionFila: 1,
    estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
    estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI,
    hashTokenInicio: "a".repeat(64),
    hashSesionWeb: null,
    sesionWebCreadaEn: null,
    nonceVinculoCifrado: null,
    hashNonceVinculo: null,
    venceVinculoEn: null,
    twofaId: null,
    tipoDocumento: null,
    documentoCifrado: null,
    bearerCifrado: null,
    credencialVenceEn: null,
    intentosDocumento: 0,
    intentosCodigo: 0,
    reenviosCodigo: 0,
    intentosVinculo: 0,
    venceEn: new Date(now.getTime() + 600_000),
    completadaEn: null,
    custodiaPurgadaEn: null,
    fechaCreacion: now,
    fechaModificacion: now,
    usuarioCreacion: "prueba",
    usuarioModificacion: "prueba",
    ...changes,
  };
}

export function createPrismaClientFixture(options: { query?: Mock; outerQuery?: Mock; execute?: Mock; transaction?: Mock } = {}) {
  const query = options.query ?? vi.fn();
  const outerQuery = options.outerQuery ?? query;
  const execute = options.execute ?? vi.fn().mockResolvedValue(1);
  const base = new PrismaClient({ datasources: { db: { url: "postgresql://prueba:prueba@no-conectar.invalid/prueba_test" } } });
  const methods = new Map<PropertyKey, unknown>([
    ["$queryRaw", query],
    ["$executeRaw", execute],
    ["$disconnect", vi.fn().mockResolvedValue(undefined)],
    ["solicitudVerificacion", { findUnique: vi.fn(async () => (await outerQuery())?.[0] ?? null) }],
    ["limiteVerificacion", { findUnique: vi.fn(async () => (await query())?.[0] ?? null) }],
  ]);
  const transactionClient = new Proxy(base, { get: (_target, property) => methods.get(property) });
  const transaction =
    options.transaction ?? vi.fn((operation: (tx: Prisma.TransactionClient) => Promise<unknown>) => operation(transactionClient));
  const client = new Proxy(base, {
    get: (_target, property) => {
      if (property === "$transaction") return transaction;
      if (property === "$queryRaw") return outerQuery;
      return methods.get(property);
    },
  });
  return { client, transactionClient, query, outerQuery, execute, transaction };
}
