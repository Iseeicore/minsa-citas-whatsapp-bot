import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import { createPortalBrowserFixture, createPortalViewResult } from "@/tests/support/portal-browser";
import { describe, expect, it } from "vitest";

const TOKEN = "A".repeat(43);

describe("controlador del modal de verificación", () => {
  it("abrir el enlace canjea una sesión web sin verificar un documento", async () => {
    const fixture = createPortalBrowserFixture();
    fixture.clientState.start();
    await fixture.clientState.refreshPortalSesion();
    expect(fixture.viewStates.at(-1)).toMatchObject({ open: true, view: { paso: PortalVerificacionStep.DOCUMENTO } });
    expect(fixture.client.submitOperation).toHaveBeenCalledOnce();
    expect(fixture.client.getSesion).not.toHaveBeenCalled();
    expect(JSON.stringify(fixture.viewStates)).not.toContain(TOKEN);
  });

  it("envía documento después del canje y con CSRF, sin guardarlo en el modelo", async () => {
    const fixture = createPortalBrowserFixture();
    fixture.clientState.start();
    await fixture.clientState.submitDocumentoIdentidad({ tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    expect(fixture.client.submitOperation.mock.calls.map(([operation]) => operation)).toEqual([
      PortalVerificacionOperation.SESSION,
      PortalVerificacionOperation.DOCUMENTO,
    ]);
    expect(fixture.client.submitOperation.mock.calls[1]).toEqual([
      PortalVerificacionOperation.DOCUMENTO,
      { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" },
      "csrf-prueba",
      expect.any(AbortSignal),
    ]);
    expect(fixture.replaceUrl).toHaveBeenCalledWith("/verificacion");
    expect(fixture.viewStates.at(-1)?.view?.paso).toBe(PortalVerificacionStep.CODIGO);
    expect(JSON.stringify(fixture.viewStates)).not.toContain("12345678");
    expect(JSON.stringify(fixture.viewStates)).not.toContain(TOKEN);
  });

  it("recupera el paso con cookie después de limpiar la URL, sin repetir el canje", async () => {
    const fixture = createPortalBrowserFixture("https://responde.test/verificacion");
    fixture.clientState.start();
    await fixture.clientState.refreshPortalSesion();
    expect(fixture.viewStates.at(-1)?.view?.paso).toBe(PortalVerificacionStep.CODIGO);
    expect(fixture.client.getSesion).toHaveBeenCalledOnce();
    expect(fixture.client.submitOperation).not.toHaveBeenCalled();
  });

  it("si el canje idempotente recupera otro paso, lo muestra sin enviar un documento nuevo", async () => {
    const fixture = createPortalBrowserFixture();
    fixture.client.submitOperation.mockResolvedValue(createPortalViewResult(PortalVerificacionStep.CODIGO));
    fixture.clientState.start();
    await fixture.clientState.submitDocumentoIdentidad({ tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    expect(fixture.client.submitOperation).toHaveBeenCalledOnce();
    expect(fixture.viewStates.at(-1)?.view?.paso).toBe(PortalVerificacionStep.CODIGO);
  });

  it("rechaza enlaces malformados sin solicitar datos al servidor", () => {
    const fixture = createPortalBrowserFixture("https://responde.test/?v=incorrecto");
    fixture.clientState.start();
    expect(fixture.viewStates.at(-1)?.view?.paso).toBe(PortalVerificacionStep.UNAVAILABLE);
    expect(fixture.client.submitOperation).not.toHaveBeenCalled();
    expect(fixture.replaceUrl).toHaveBeenCalledWith("/verificacion");
  });

  it("cerrar la ventana no cancela automáticamente la solicitud", () => {
    const fixture = createPortalBrowserFixture();
    fixture.clientState.start();
    fixture.clientState.closePortal();
    expect(fixture.viewStates.at(-1)?.open).toBe(false);
    expect(fixture.client.submitOperation).not.toHaveBeenCalled();
    expect(fixture.replaceUrl).toHaveBeenCalledWith("/");
  });

  it("ignora una respuesta recibida después de desmontar el portal", async () => {
    const fixture = createPortalBrowserFixture("https://responde.test/verificacion");
    let resolver: ((value: ReturnType<typeof createPortalViewResult>) => void) | undefined;
    fixture.client.getSesion.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolver = resolve;
        }),
    );
    const detener = fixture.clientState.start();
    const pendiente = fixture.clientState.refreshPortalSesion();
    expect(fixture.client.getSesion).toHaveBeenCalledOnce();
    expect(resolver).toBeTypeOf("function");
    detener();
    const total = fixture.viewStates.length;
    resolver?.(createPortalViewResult(PortalVerificacionStep.VINCULO));
    await pendiente;
    expect(fixture.client.getSesion.mock.calls[0][0]?.aborted).toBe(true);
    expect(fixture.viewStates).toHaveLength(total);
  });
});
