import { ACTOR_SISTEMA_BOT } from "@/lib/db/actor";
import { DireccionMensajeId } from "@/lib/enums/direccion-mensaje-id";
import { TipoMensajeId } from "@/lib/enums/tipo-mensaje-id";
import { createPrismaEnmascaradoMensajesStore } from "@/lib/verificacion/enmascarado-mensajes-store";
import { createOperacionPostgresFixture } from "@/tests/support/operacion-verificacion-postgres";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import { VERIFICACION_POSTGRES_TEST_URL } from "@/tests/support/smoke-postgres";
import type { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

async function expectHistoricalCursor(client: PrismaClient, processId: string, expected: { id: string; fechaCreacion: Date }) {
  const progress = await client.progresoEnmascaradoMensaje.findUniqueOrThrow({ where: { id: processId } });
  expect(progress).toMatchObject({ ultimoId: expected.id, ultimaFecha: expected.fechaCreacion, corteEn: expected.fechaCreacion });
}

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("enmascarado-mensajes-store con PostgreSQL desechable", () => {
  const fixture = createOperacionPostgresFixture("enmascarado-mensajes-store-pg");

  it("no agota el lote histórico con seis dígitos de contexto desconocido", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    const usuario = await fixture.client.usuario.create({ data: { waId: `${fixture.solicitudes.prefix}-historico-${randomUUID()}` } });
    const codigoId = `00000000-${randomUUID().slice(9)}`;
    const documentoId = `ffffffff-${randomUUID().slice(9)}`;
    const proceso = `${fixture.solicitudes.prefix}-historico`;
    const maskStore = createPrismaEnmascaradoMensajesStore({
      client: fixture.client,
      executor: createPersistenciaExecutorFixture(),
      processId: proceso,
    });
    const datos = {
      usuarioId: usuario.id,
      direccionMensajeId: DireccionMensajeId.ENTRANTE,
      tipoMensajeId: TipoMensajeId.TEXTO,
      procesadoEn: new Date("2026-11-26T20:00:00Z"),
    };
    try {
      await fixture.client.mensaje.createMany({
        data: [
          { ...datos, id: codigoId, contenido: "Código: 123456", fechaHora: new Date("1900-01-01T00:00:00Z") },
          { ...datos, id: documentoId, contenido: "Mi documento: 12345678", fechaHora: new Date("1900-01-02T00:00:00Z") },
        ],
      });
      const codigo = await fixture.client.mensaje.findUniqueOrThrow({ where: { id: codigoId } });
      await fixture.client.progresoEnmascaradoMensaje.create({
        data: {
          id: proceso,
          corteEn: codigo.fechaCreacion,
          ultimaFecha: codigo.fechaCreacion,
          ultimoId: "00000000-0000-0000-0000-000000000000",
        },
      });
      const primero = await maskStore.maskHistoricalMensajes(1);
      expect(primero).toEqual({ mensajesEnmascarados: 0, historicoCompletado: false });
      await expectHistoricalCursor(fixture.client, proceso, codigo);
      const resumen = await maskStore.maskHistoricalMensajes(1);
      const documento = await fixture.client.mensaje.findUniqueOrThrow({ where: { id: documentoId } });
      expect(documento.contenido).not.toContain("12345678");
      expect(resumen.mensajesEnmascarados).toBe(1);
      await expectHistoricalCursor(fixture.client, proceso, documento);
      expect((await fixture.client.mensaje.findUniqueOrThrow({ where: { id: codigoId } })).contenido).toBe("Código: 123456");
      expect(await maskStore.maskHistoricalMensajes(1)).toEqual({ mensajesEnmascarados: 0, historicoCompletado: true });
      expect(await maskStore.maskHistoricalMensajes(1)).toEqual({ mensajesEnmascarados: 0, historicoCompletado: true });
    } finally {
      await fixture.client.mensaje.deleteMany({ where: { usuarioId: usuario.id } });
      await fixture.client.progresoEnmascaradoMensaje.deleteMany({ where: { id: proceso } });
      await fixture.client.usuario.update({
        where: { id: usuario.id },
        data: { activo: false, eliminadoEn: usuario.fechaCreacion, eliminadoPor: ACTOR_SISTEMA_BOT },
      });
    }
  });
});
