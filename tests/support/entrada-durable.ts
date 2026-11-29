import type { EntradaDurableStore } from "@/lib/types/whatsapp/entrada-durable.types";
import { vi } from "vitest";

export function createEntradaDurableStoreFixture() {
  return {
    hasPendingEntradas: vi.fn<EntradaDurableStore["hasPendingEntradas"]>().mockResolvedValue(true),
    saveEntradaDurable: vi.fn<EntradaDurableStore["saveEntradaDurable"]>().mockResolvedValue(undefined),
    claimNextEntradaDurable: vi.fn<EntradaDurableStore["claimNextEntradaDurable"]>().mockResolvedValue(undefined),
    renewEntradaLease: vi.fn<EntradaDurableStore["renewEntradaLease"]>().mockResolvedValue(true),
    assertEntradaLeaseActive: vi.fn<EntradaDurableStore["assertEntradaLeaseActive"]>().mockResolvedValue(undefined),
    completeEntradaDurable: vi.fn<EntradaDurableStore["completeEntradaDurable"]>().mockResolvedValue(true),
    retryEntradaDurable: vi.fn<EntradaDurableStore["retryEntradaDurable"]>().mockResolvedValue(true),
    failEntradaDurable: vi.fn<EntradaDurableStore["failEntradaDurable"]>().mockResolvedValue(true),
  };
}
