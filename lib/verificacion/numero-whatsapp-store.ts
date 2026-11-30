import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
import type { NumeroWhatsappStore } from "@/lib/types/verificacion/numero-whatsapp.types";
import type { PrismaClient } from "@prisma/client";

export function createPrismaNumeroWhatsappStore({
  client,
  executor,
}: {
  client: PrismaClient;
  executor: PersistenciaExecutor;
}): NumeroWhatsappStore {
  return {
    findNumeroByWhatsappEmisor: (waId) =>
      executor.executePersistenciaOperation({
        operation: VerificacionPersistenceOperation.FIND_WHATSAPP_NUMBER,
        run: async () => (await client.usuario.findUnique({ where: { waId }, select: { phoneNumber: true } }))?.phoneNumber ?? undefined,
      }),
  };
}
