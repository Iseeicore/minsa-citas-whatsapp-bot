import { AsyncLocalStorage } from "node:async_hooks";

const requestContext = new AsyncLocalStorage<{ signal: AbortSignal; deadlineMonotonicMs?: number }>();

export function withHttpSignal<T>(signal: AbortSignal, operation: () => T, deadlineMonotonicMs?: number): T {
  const previousContext = requestContext.getStore();
  const activeSignal = previousContext ? AbortSignal.any([previousContext.signal, signal]) : signal;
  let effectiveDeadlineMs = previousContext?.deadlineMonotonicMs;
  if (effectiveDeadlineMs === undefined) effectiveDeadlineMs = deadlineMonotonicMs;
  else if (deadlineMonotonicMs !== undefined) effectiveDeadlineMs = Math.min(effectiveDeadlineMs, deadlineMonotonicMs);
  return requestContext.run({ signal: activeSignal, deadlineMonotonicMs: effectiveDeadlineMs }, operation);
}

export function getHttpSignal(): AbortSignal | undefined {
  return requestContext.getStore()?.signal;
}

export function getRemainingHttpTimeMs(nowMonotonicMs: number): number | undefined {
  const deadlineMonotonicMs = requestContext.getStore()?.deadlineMonotonicMs;
  return deadlineMonotonicMs === undefined ? undefined : Math.max(0, deadlineMonotonicMs - nowMonotonicMs);
}
