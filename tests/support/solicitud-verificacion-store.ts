import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture } from "@/tests/support/solicitud-verificacion";
import { vi } from "vitest";

export function createSolicitudStoreFixture(readRows?: object[]) {
  const query = vi.fn();
  if (readRows) query.mockResolvedValueOnce([]).mockResolvedValueOnce(readRows);
  const outerQuery = vi.fn();
  const simulated = createPrismaClientFixture({ query: query, outerQuery: outerQuery });
  return {
    store: createPrismaSolicitudVerificacionStore({
      client: simulated.client,
      hashEmisor: createVerificacionHashFixture(Buffer.alloc(32, 14)),
      executor: createPersistenciaExecutorFixture(),
    }),
    query,
    outerQuery,
    transaction: simulated.transaction,
  };
}
