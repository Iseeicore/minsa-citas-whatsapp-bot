import { prisma } from "@/lib/db/prisma";
import { ACTOR_SISTEMA_BOT, declararActor } from "@/lib/db/actor";
import { DireccionMensajeId } from "@/lib/enums/direccion-mensaje-id";
import { TipoMensajeId } from "@/lib/enums/tipo-mensaje-id";
import type { InboundBuffer, PendingInbound, PendingSummary } from "@/lib/whatsapp/inbound/inbound-buffer";

type ClaimedRow = {
  usuario_id: string;
  wa_message_id: string;
  contenido: string | null;
  media_id: string | null;
  tipo_mensaje_id: number;
  fecha_hora: Date;
  fecha_creacion: Date;
};

export function createPostgresInboundBuffer(): InboundBuffer {
  return {
    async summarize(usuarioId: string): Promise<PendingSummary> {
      const [row] = await prisma.$queryRaw<Array<{ count: number; newest: string | null; oldest: Date | null }>>`
        SELECT count(*)::int AS count,
               (array_agg(wa_message_id ORDER BY fecha_creacion DESC))[1] AS newest,
               min(fecha_creacion) AS oldest
        FROM chatbot.mensaje
        WHERE usuario_id = ${usuarioId}::uuid AND direccion_mensaje_id = ${DireccionMensajeId.ENTRANTE} AND procesado_en IS NULL AND NOT entrada_durable`;

      return { count: row?.count ?? 0, newestWaMessageId: row?.newest ?? undefined, oldestArrivedAt: row?.oldest ?? undefined };
    },

    async claim(usuarioId: string, limit: number, ownerWaMessageId: string): Promise<PendingInbound[]> {
      const [, rows] = await prisma.$transaction([
        declararActor(ACTOR_SISTEMA_BOT),
        prisma.$queryRaw<ClaimedRow[]>`
          UPDATE chatbot.mensaje SET procesado_en = now()
          WHERE id IN (
            SELECT id FROM chatbot.mensaje
            WHERE usuario_id = ${usuarioId}::uuid AND direccion_mensaje_id = ${DireccionMensajeId.ENTRANTE} AND procesado_en IS NULL AND NOT entrada_durable
              AND (tipo_mensaje_id IN (${TipoMensajeId.TEXTO}, ${TipoMensajeId.IMAGEN}) OR wa_message_id = ${ownerWaMessageId})
            ORDER BY fecha_hora, fecha_creacion
            LIMIT ${limit}
            FOR UPDATE
          )
          RETURNING usuario_id, wa_message_id, contenido, media_id, tipo_mensaje_id, fecha_hora, fecha_creacion`,
      ]);

      return rows
        .map((row) => ({
          usuarioId: row.usuario_id,
          waMessageId: row.wa_message_id,
          contenido: row.contenido,
          mediaId: row.media_id,
          tipoMensajeId: row.tipo_mensaje_id as TipoMensajeId,
          fechaHora: row.fecha_hora,
          arrivedAt: row.fecha_creacion,
        }))
        .sort((a, b) => a.fechaHora.getTime() - b.fechaHora.getTime() || a.arrivedAt.getTime() - b.arrivedAt.getTime());
    },

    async discard(waMessageId: string): Promise<void> {
      await prisma.$transaction([
        declararActor(ACTOR_SISTEMA_BOT),
        prisma.mensaje.updateMany({ where: { waMessageId, procesadoEn: null, entradaDurable: false }, data: { procesadoEn: new Date() } }),
      ]);
    },

    async wasRepeated(usuarioId: string, waMessageId: string, contenido: string, since: Date): Promise<boolean> {
      const repetido = await prisma.mensaje.findFirst({
        where: {
          usuarioId,
          direccionMensajeId: DireccionMensajeId.ENTRANTE,
          waMessageId: { not: waMessageId },
          contenido,
          procesadoEn: { not: null },
          fechaCreacion: { gte: since },
        },
        select: { id: true },
      });

      return repetido !== null;
    },

    async expireStale(olderThan: Date): Promise<number> {
      const [, vencidos] = await prisma.$transaction([
        declararActor(ACTOR_SISTEMA_BOT),
        prisma.mensaje.updateMany({
          where: {
            direccionMensajeId: DireccionMensajeId.ENTRANTE,
            procesadoEn: null,
            entradaDurable: false,
            fechaHora: { lt: olderThan },
          },
          data: { procesadoEn: new Date() },
        }),
      ]);

      return vencidos.count;
    },
  };
}
