import { ApiRequestStatus } from "@/lib/enums/api-request-status";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import { createPortalBrowserFixture } from "@/tests/support/portal-browser";
import { describe, expect, it } from "vitest";

describe("canje y recuperación del portal", () => {
  it("al abrir canjea con POST y elimina el token de la URL antes de recibir respuesta", async () => {
    const fixture = createPortalBrowserFixture(undefined, PortalVerificacionStep.DOCUMENTO);
    fixture.client.submitOperation.mockReturnValue(new Promise(() => undefined));
    fixture.clientState.start();
    expect(fixture.replaceUrl).toHaveBeenCalledWith("/verificacion");
    await Promise.resolve();
    expect(fixture.client.submitOperation).toHaveBeenCalledOnce();
    expect(JSON.stringify(fixture.viewStates)).not.toContain("A".repeat(43));
    fixture.clientState.closePortal();
  });

  it("la repetición del efecto de montaje no consume dos veces el acceso ni pierde el token al limpiar la URL", async () => {
    const fixture = createPortalBrowserFixture(undefined, PortalVerificacionStep.DOCUMENTO);
    const detener = fixture.clientState.start();
    detener();
    fixture.clientState.start();
    await fixture.settled;
    expect(fixture.client.submitOperation).toHaveBeenCalledOnce();
    expect(fixture.client.getSesion).not.toHaveBeenCalled();
    expect(fixture.viewStates.at(-1)?.view?.paso).toBe(PortalVerificacionStep.DOCUMENTO);
  });

  it("un fallo temporal del canje conserva el acceso en memoria y Reintentar vuelve a canjear", async () => {
    const fixture = createPortalBrowserFixture(undefined, PortalVerificacionStep.DOCUMENTO);
    fixture.client.submitOperation.mockResolvedValueOnce({
      status: ApiRequestStatus.ERROR,
      message: "Temporal",
      httpStatus: 503,
      lastData: { paso: PortalVerificacionStep.UNAVAILABLE },
    });
    fixture.clientState.start();
    await fixture.settled;
    await fixture.clientState.refreshPortalSesion();
    expect(fixture.client.submitOperation).toHaveBeenCalledTimes(2);
    expect(fixture.client.getSesion).not.toHaveBeenCalled();
    expect(fixture.viewStates.at(-1)?.view?.paso).toBe(PortalVerificacionStep.DOCUMENTO);
  });

  it.each([400, 403, 409, 422, 429])("un %s de una operación no sustituye el formulario por una pantalla terminal", async (httpStatus) => {
    const fixture = createPortalBrowserFixture(undefined, PortalVerificacionStep.DOCUMENTO);
    fixture.client.submitOperation.mockResolvedValueOnce({
      status: ApiRequestStatus.DATA,
      data: { paso: PortalVerificacionStep.CODIGO, csrf: "csrf-prueba" },
    });
    fixture.clientState.start();
    await fixture.settled;
    fixture.client.submitOperation.mockResolvedValueOnce({
      status: ApiRequestStatus.ERROR,
      message: "Conflicto",
      httpStatus,
      lastData: { paso: PortalVerificacionStep.UNAVAILABLE },
    });
    await fixture.clientState.submitCodigoIdentidad("1234");
    expect(fixture.client.submitOperation).toHaveBeenCalledTimes(2);
    expect(fixture.viewStates.at(-1)?.view?.paso).toBe(PortalVerificacionStep.CODIGO);
    expect(fixture.replaceUrl).toHaveBeenCalledWith("/verificacion");
  });

  it.each([401, 404])("un canje rechazado con %s elimina el acceso y muestra la pantalla terminal", async (httpStatus) => {
    const fixture = createPortalBrowserFixture(undefined, PortalVerificacionStep.DOCUMENTO);
    fixture.client.submitOperation.mockResolvedValue({
      status: ApiRequestStatus.ERROR,
      message: "Acceso no disponible",
      httpStatus,
      lastData: { paso: PortalVerificacionStep.DOCUMENTO, csrf: "no-conservar" },
    });
    fixture.clientState.start();
    await fixture.settled;
    expect(fixture.viewStates.at(-1)?.view).toEqual({ paso: PortalVerificacionStep.UNAVAILABLE });
    expect(fixture.replaceUrl).toHaveBeenCalledWith("/verificacion");
    await fixture.clientState.refreshPortalSesion();
    expect(fixture.client.submitOperation).toHaveBeenCalledOnce();
    expect(fixture.client.getSesion).toHaveBeenCalledOnce();
  });
});
