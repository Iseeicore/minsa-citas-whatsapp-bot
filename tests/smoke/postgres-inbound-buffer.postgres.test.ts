import { ACTOR_SISTEMA_BOT } from "@/lib/db/actor";
import { DireccionMensajeId } from "@/lib/enums/direccion-mensaje-id";
import { TipoMensajeId } from "@/lib/enums/tipo-mensaje-id";
import { createPostgresInboundBuffer } from "@/lib/whatsapp/inbound/postgres-inbound-buffer";
import { createOperacionPostgresFixture } from "@/tests/support/operacion-verificacion-postgres";
import { VERIFICACION_POSTGRES_TEST_URL } from "@/tests/support/smoke-postgres";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("postgres-inbound-buffer con PostgreSQL desechable", () => {
  const fixture = createOperacionPostgresFixture("postgres-inbound-buffer-pg");

  it("el vencimiento del buffer heredado no descarta los mensajes de la recepción durable", async () => {
    const usuario = await fixture.client.usuario.create({ data: { waId: `${fixture.solicitudes.prefix}-arranque-${randomUUID()}` } });
    const idDurable = randomUUID();
    const idHeredado = randomUUID();
    const datos = {
      usuarioId: usuario.id,
      direccionMensajeId: DireccionMensajeId.ENTRANTE,
      tipoMensajeId: TipoMensajeId.TEXTO,
      fechaHora: new Date("1900-01-01T00:00:00Z"),
    };
    try {
      await fixture.client.mensaje.createMany({
        data: [
          { ...datos, id: idDurable, entradaDurable: true },
          { ...datos, id: idHeredado },
        ],
      });
      expect(await createPostgresInboundBuffer().expireStale(new Date("1901-01-01T00:00:00Z"))).toBe(1);
      expect((await fixture.client.mensaje.findUniqueOrThrow({ where: { id: idDurable } })).procesadoEn).toBeNull();
      expect((await fixture.client.mensaje.findUniqueOrThrow({ where: { id: idHeredado } })).procesadoEn).toBeInstanceOf(Date);
    } finally {
      await fixture.client.mensaje.deleteMany({ where: { usuarioId: usuario.id } });
      await fixture.client.usuario.update({
        where: { id: usuario.id },
        data: { activo: false, eliminadoEn: usuario.fechaCreacion, eliminadoPor: ACTOR_SISTEMA_BOT },
      });
    }
  });
});
