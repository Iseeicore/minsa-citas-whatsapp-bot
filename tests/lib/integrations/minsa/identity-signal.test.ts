import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { validateUser, verifyCode } from "@/lib/integrations/minsa/identity";
import { configureLogger } from "@/lib/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.stubEnv("SANDBOX_USE_REAL_MINSA", "true");
  vi.stubEnv("MINSA_INTEGRATION_SECRET", "secreto-simulado");
  vi.stubEnv("MINSA_API_HOST", "https://minsa.example.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("cancelación de solicitudes de identidad MINSA", () => {
  it.each(["documento", "codigo"])("propaga la señal al transporte de %s sin modificar el contenido", async (operacion) => {
    const controlador = new AbortController();
    const enviar = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify({ valido: true, twofa_id: "desafio", success: true, token: "credencial" })),
    );
    vi.stubGlobal("fetch", enviar);

    if (operacion === "documento") await validateUser("12345678", TipoDocumento.DNI, controlador.signal);
    else await verifyCode("desafio", "1234", controlador.signal);

    expect(enviar.mock.calls[0][1]?.signal).toBe(controlador.signal);
    expect(JSON.parse(String(enviar.mock.calls[0][1]?.body))).toMatchObject(
      operacion === "documento" ? { numero_documento: "12345678" } : { twofa_id: "desafio", code: "1234" },
    );
  });

  it("aborta una petición pendiente sin registrar el documento ni el código", async () => {
    const controlador = new AbortController();
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea) });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        (_url, opciones) =>
          new Promise((_resolve, rechazar) => {
            if (!opciones?.signal) return rechazar(new DOMException("Señal ausente", "InvalidStateError"));
            opciones?.signal?.addEventListener("abort", () => rechazar(new DOMException("Solicitud cancelada", "AbortError")), {
              once: true,
            });
          }),
      ),
    );
    try {
      const pendiente = validateUser("12345678", TipoDocumento.DNI, controlador.signal);
      controlador.abort();

      await expect(pendiente).rejects.toMatchObject({ name: "AbortError" });
      expect(lineas.join("\n")).not.toMatch(/12345678|secreto-simulado|"code"/);
    } finally {
      restaurar();
    }
  });
});
