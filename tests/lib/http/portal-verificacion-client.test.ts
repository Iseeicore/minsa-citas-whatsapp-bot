import { ApiRequestStatus } from "@/lib/enums/api-request-status";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { createPortalVerificacionClient } from "@/lib/http/portal-verificacion-client";
import { describe, expect, it, vi } from "vitest";

describe("cliente del portal de verificación", () => {
  it("envía documento y CSRF únicamente en cuerpo y cabecera del mismo origen", async () => {
    const transporte = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ paso: "CODIGO", csrf: "A".repeat(42) + "E" }));
    const client = createPortalVerificacionClient({ transport: transporte });

    const resultado = await client.submitOperation(
      PortalVerificacionOperation.DOCUMENTO,
      { tipoDocumento: "01", numeroDocumento: "12345678" },
      "csrf-actual",
    );

    expect(resultado.status).toBe(ApiRequestStatus.DATA);
    expect(transporte).toHaveBeenCalledWith(
      "/api/verificacion/documento",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        body: JSON.stringify({ tipoDocumento: "01", numeroDocumento: "12345678" }),
        headers: { "Content-Type": "application/json", "X-CSRF-Token": "csrf-actual" },
      }),
    );
    expect(transporte.mock.calls[0][0]).not.toContain("12345678");
  });

  it("consulta la sesión sin efectuar canje ni enviar cuerpo", async () => {
    const transporte = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ paso: "DOCUMENTO", csrf: "A".repeat(42) + "I" }));
    const clientState = new AbortController();

    await createPortalVerificacionClient({ transport: transporte }).getSesion(clientState.signal);

    expect(transporte).toHaveBeenCalledWith(
      "/api/verificacion/sesion",
      expect.objectContaining({ method: "GET", signal: expect.any(AbortSignal) }),
    );
    expect(transporte.mock.calls[0][1]).not.toHaveProperty("body");
  });

  it("conserva la vista de error validada y no presenta un HTTP fallido como éxito", async () => {
    const view = { paso: "NO_DISPONIBLE", mensaje: "El enlace ya no está disponible." };
    const transporte = vi.fn<typeof fetch>().mockResolvedValue(Response.json(view, { status: 403 }));

    expect(await createPortalVerificacionClient({ transport: transporte }).getSesion()).toEqual({
      status: ApiRequestStatus.ERROR,
      message: view.mensaje,
      httpStatus: 403,
      lastData: view,
    });
  });

  it("rechaza respuestas que incluyan un token privado sin incorporarlas al resultado", async () => {
    const transporte = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ paso: "VINCULO", bearer: "SECRETO_NO_PUBLICAR" }));

    const resultado = await createPortalVerificacionClient({ transport: transporte }).getSesion();

    expect(resultado.status).toBe(ApiRequestStatus.ERROR);
    expect(JSON.stringify(resultado)).not.toContain("SECRETO_NO_PUBLICAR");
  });

  it("no filtra errores de red ni errores JSON al usuario", async () => {
    const transporte = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("token=SECRETO_RED"));
    const resultado = await createPortalVerificacionClient({ transport: transporte }).getSesion();

    expect(resultado.status).toBe(ApiRequestStatus.ERROR);
    expect(JSON.stringify(resultado)).not.toContain("SECRETO_RED");
    transporte.mockResolvedValue(new Response("no-json"));
    expect((await createPortalVerificacionClient({ transport: transporte }).getSesion()).status).toBe(ApiRequestStatus.ERROR);
  });

  it("aborta la petición real al alcanzar el plazo, en lugar de dejarla abierta", async () => {
    vi.useFakeTimers();
    const clientState = new AbortController();
    let recibida: AbortSignal | undefined;
    const transporte = vi.fn<typeof fetch>().mockImplementation(
      (_ruta, opciones) =>
        new Promise((_resolve, reject) => {
          recibida = opciones?.signal ?? undefined;
          recibida?.addEventListener("abort", () => reject(new DOMException("Abortado", "AbortError")), { once: true });
        }),
    );
    const pendiente = createPortalVerificacionClient({ transport: transporte }).getSesion(clientState.signal);
    try {
      await vi.advanceTimersByTimeAsync(30_000);
      expect(recibida?.aborted).toBe(true);
      expect((await pendiente).status).toBe(ApiRequestStatus.ERROR);
    } finally {
      clientState.abort();
      await pendiente;
      vi.useRealTimers();
    }
  });
  it("preserva el mensaje de apiError sin tratarlo como una vista ni retener campos privados", async () => {
    const cuerpoError = { error: "FORBIDDEN", message: "El enlace ya no está disponible." };
    const transporte = vi.fn<typeof fetch>().mockResolvedValue(Response.json(cuerpoError, { status: 403 }));
    const resultado = await createPortalVerificacionClient({ transport: transporte }).getSesion();
    expect(resultado).toEqual({ status: ApiRequestStatus.ERROR, message: cuerpoError.message, httpStatus: 403 });
    expect(resultado).not.toHaveProperty("lastData");
  });
});
