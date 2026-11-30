import { getHttpSignal, getRemainingHttpTimeMs, withHttpSignal } from "@/lib/http/request-context";
import { timedFetch } from "@/lib/observability/http";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("plazo HTTP aislado por operación", () => {
  it("conserva el menor vencimiento monotónico al anidar y restaura el contexto exterior", () => {
    const exterior = new AbortController();
    const interior = new AbortController();
    expect(getRemainingHttpTimeMs(100)).toBeUndefined();
    withHttpSignal(
      exterior.signal,
      () => {
        expect(getRemainingHttpTimeMs(100)).toBe(400);
        withHttpSignal(interior.signal, () => expect(getRemainingHttpTimeMs(100)).toBe(400), 900);
        withHttpSignal(interior.signal, () => expect(getRemainingHttpTimeMs(100)).toBe(200), 300);
        withHttpSignal(interior.signal, () => expect(getRemainingHttpTimeMs(600)).toBe(0));
        expect(getRemainingHttpTimeMs(100)).toBe(400);
      },
      500,
    );
    expect(getRemainingHttpTimeMs(100)).toBeUndefined();
  });
  it("mantiene exactamente el init de los consumidores sin contexto", async () => {
    const peticion = { method: "POST", signal: new AbortController().signal };
    const enviar = vi.fn<typeof fetch>(async () => new Response("{}"));
    vi.stubGlobal("fetch", enviar);

    await timedFetch("minsa", "validateUser", "https://example.test/identity", peticion);

    expect(enviar.mock.calls[0][1]).toBe(peticion);
    expect(getHttpSignal()).toBeUndefined();
  });

  it("aborta una petición pendiente cuando vence el plazo de su contexto", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, rechazar) => {
            const signal = init?.signal;
            if (!signal) return rechazar(new TypeError("Falta señal"));
            signal.addEventListener("abort", () => rechazar(signal.reason), { once: true });
            signal.throwIfAborted();
          }),
      ),
    );
    const signal = AbortSignal.timeout(15);

    await expect(withHttpSignal(signal, () => timedFetch("minsa", "validateUser", "https://example.test/identity"))).rejects.toMatchObject({
      name: "TimeoutError",
    });
    expect(getHttpSignal()).toBeUndefined();
  });

  it("combina la cancelación explícita con los contextos anidados sin perder el exterior", async () => {
    const exterior = new AbortController();
    const interior = new AbortController();
    const explicita = new AbortController();
    let recibida: AbortSignal | null | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        recibida = init?.signal;
        return new Response("{}");
      }),
    );

    await withHttpSignal(exterior.signal, () =>
      withHttpSignal(interior.signal, () =>
        timedFetch("minsa", "validateUser", "https://example.test/identity", { signal: explicita.signal }),
      ),
    );
    exterior.abort();

    expect(recibida?.aborted).toBe(true);
    expect(interior.signal.aborted).toBe(false);
    expect(explicita.signal.aborted).toBe(false);
  });
});
