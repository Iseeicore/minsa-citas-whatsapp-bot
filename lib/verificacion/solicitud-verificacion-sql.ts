import type { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { Prisma } from "@prisma/client";
export function buildSolicitudEmisorLockSql(waId: string, proposito: PropositoVerificacion): Prisma.Sql {
  return Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${waId}), hashtext(${proposito}))`;
}
