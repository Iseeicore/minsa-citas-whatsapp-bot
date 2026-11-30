import { getHttpSignal } from "@/lib/http/request-context";
import { AsyncLocalStorage } from "node:async_hooks";

const entradaContext = new AsyncLocalStorage<{ assertActive: () => Promise<void>; receivedAt?: Date }>();

export function hasEntradaDurableContext(): boolean {
  return entradaContext.getStore() !== undefined;
}

export function withEntradaDurableContext<T>(assertActive: () => Promise<void>, run: () => Promise<T>, receivedAt?: Date): Promise<T> {
  return entradaContext.run({ assertActive, receivedAt }, run);
}

export function getEntradaDurableReceivedAt(): Date | undefined {
  return entradaContext.getStore()?.receivedAt;
}

export async function assertEntradaDurableActive(): Promise<void> {
  getHttpSignal()?.throwIfAborted();
  await entradaContext.getStore()?.assertActive();
  getHttpSignal()?.throwIfAborted();
}
