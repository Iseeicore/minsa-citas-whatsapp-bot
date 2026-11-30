import { ENTRADA_DURABLE_MAX_ATTEMPTS } from "@/lib/constants/limits/entrada-durable";
import { ACTOR_SISTEMA_BOT } from "@/lib/db/actor";
import { DireccionMensajeId } from "@/lib/enums/direccion-mensaje-id";
import { TipoMensajeId } from "@/lib/enums/tipo-mensaje-id";
import { createOperacionPostgresFixture, requireEntradaDurableLease } from "@/tests/support/operacion-verificacion-postgres";
import { VERIFICACION_POSTGRES_TEST_URL } from "@/tests/support/smoke-postgres";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("entrada-durable-store-fallos con PostgreSQL desechable", () => {
  const fixture = createOperacionPostgresFixture("entrada-durable-store-fallos-pg");

  it("el cierre fallido marca el mensaje durable atendido y preserva un mensaje heredado", async () => {
    const { clave } = await fixture.saveEntradaFixture();
    const reclamo = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    const usuario = await fixture.client.usuario.create({ data: { waId: `${fixture.solicitudes.prefix}-fallido-${randomUUID()}` } });
    const heredadoId = randomUUID();
    try {
      await fixture.client.mensaje.createMany({
        data: [
          {
            usuarioId: usuario.id,
            waMessageId: clave,
            entradaDurable: true,
            direccionMensajeId: DireccionMensajeId.ENTRANTE,
            tipoMensajeId: TipoMensajeId.TEXTO,
            fechaHora: new Date("2026-11-26T20:00:00Z"),
          },
          {
            id: heredadoId,
            usuarioId: usuario.id,
            direccionMensajeId: DireccionMensajeId.ENTRANTE,
            tipoMensajeId: TipoMensajeId.TEXTO,
            fechaHora: new Date("2026-11-26T20:00:00Z"),
          },
        ],
      });
      await fixture.client.$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET intentos = ${ENTRADA_DURABLE_MAX_ATTEMPTS}
        WHERE id = ${requireEntradaDurableLease(reclamo).id}::uuid`;
      expect(await fixture.entradaStore.failEntradaDurable(requireEntradaDurableLease(reclamo))).toBe(true);
      expect(await fixture.entradaStore.failEntradaDurable(requireEntradaDurableLease(reclamo))).toBe(false);
      const durable = await fixture.client.mensaje.findUniqueOrThrow({ where: { waMessageId: clave } });
      expect(durable.procesadoEn).toBeInstanceOf(Date);
      expect((await fixture.client.mensaje.findUniqueOrThrow({ where: { id: heredadoId } })).procesadoEn).toBeNull();
      expect(
        await fixture.client.entradaDurableWhatsapp.findUnique({ where: { id: requireEntradaDurableLease(reclamo).id } }),
      ).toMatchObject({
        estado: "FALLIDA",
        contenidoCifrado: null,
      });
    } finally {
      await fixture.client.mensaje.deleteMany({ where: { usuarioId: usuario.id } });
      await fixture.client.usuario.update({
        where: { id: usuario.id },
        data: { activo: false, eliminadoEn: usuario.fechaCreacion, eliminadoPor: ACTOR_SISTEMA_BOT },
      });
    }
  });
});
