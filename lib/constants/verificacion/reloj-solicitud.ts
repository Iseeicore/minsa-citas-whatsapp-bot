import { Prisma } from "@prisma/client";

export const VERIFICACION_CURRENT_TIME_SQL = Prisma.sql`SELECT clock_timestamp()::timestamptz(3) AS actual`;
export const SOLICITUD_LOCKED_TIME_SQL = Prisma.sql`SELECT solicitud_id, clock_timestamp()::timestamptz(3) AS actual FROM objetivo`;
