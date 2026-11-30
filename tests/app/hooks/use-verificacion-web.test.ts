import { useVerificacionWeb } from "@/app/hooks/use-verificacion-web";
import { PORTAL_INITIAL_STATE } from "@/lib/constants/verificacion/portal-navigation";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import type { PortalVerificacionBrowserStateDependencies } from "@/lib/types/verificacion/portal-verificacion-browser-state.types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const port = {
    start: vi.fn(),
    refreshPortalSesion: vi.fn(),
    submitDocumentoIdentidad: vi.fn(),
    submitCodigoIdentidad: vi.fn(),
    requestCodigoResend: vi.fn(),
    cancelVerificacion: vi.fn(),
    closePortal: vi.fn(),
  };
  return {
    port,
    setView: vi.fn(),
    useState: vi.fn(),
    useEffect: vi.fn(),
    stop: vi.fn(),
    createClient: vi.fn(),
    client: { getSesion: vi.fn(), submitOperation: vi.fn() },
    createState: vi.fn(function (dependencies: PortalVerificacionBrowserStateDependencies) {
      void dependencies;
      return port;
    }),
  };
});
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: state.useState,
  useEffect: state.useEffect,
}));
vi.mock("@/lib/http/portal-verificacion-client", () => ({ createPortalVerificacionClient: state.createClient }));
vi.mock("@/lib/verificacion/portal-verificacion-browser-state", () => ({ PortalVerificacionBrowserState: state.createState }));

beforeEach(() => {
  vi.clearAllMocks();
  state.createClient.mockReturnValue(state.client);
  state.port.start.mockReturnValue(state.stop);
  state.useState.mockImplementation((initial) => [typeof initial === "function" ? initial() : initial, state.setView]);
});
afterEach(() => vi.unstubAllGlobals());

describe("useVerificacionWeb", () => {
  it("creates the initial view without reading browser globals during render", () => {
    const result = useVerificacionWeb();
    expect(result).toMatchObject(PORTAL_INITIAL_STATE);
    expect(state.createClient).toHaveBeenCalledExactlyOnceWith({ transport: fetch });
    expect(state.port.start).not.toHaveBeenCalled();
    expect(state.useEffect).toHaveBeenCalledWith(expect.any(Function), [state.port]);
  });

  it("starts after mounting and forwards the cleanup returned by the browser state", () => {
    useVerificacionWeb();
    const startEffect = state.useEffect.mock.calls[0][0];
    expect(startEffect()).toBe(state.stop);
    expect(state.port.start).toHaveBeenCalledExactlyOnceWith();
  });

  it("passes view notifications and URL updates to the browser dependencies", () => {
    useVerificacionWeb();
    const dependencies = state.createState.mock.calls[0][0];
    const replaceState = vi.fn();
    vi.stubGlobal("window", { location: { href: "https://responde.test/?v=secret" }, history: { replaceState } });
    expect(dependencies.readUrl()).toBe("https://responde.test/?v=secret");
    dependencies.replaceUrl("/verificacion");
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/verificacion");
    dependencies.notifyViewState({ open: true, loading: false });
    expect(state.setView).toHaveBeenCalledExactlyOnceWith({ open: true, loading: false });
  });

  it("delegates every action without changing the documento or codigo contract", async () => {
    const actions = useVerificacionWeb();
    const documento = { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" };
    await actions.submitDocumento(documento);
    await actions.submitCodigo("1234");
    await actions.requestCodigoResend();
    await actions.cancelVerificacion();
    await actions.getSesion();
    actions.closePortal();
    expect(state.port.submitDocumentoIdentidad).toHaveBeenCalledExactlyOnceWith(documento);
    expect(state.port.submitCodigoIdentidad).toHaveBeenCalledExactlyOnceWith("1234");
    expect(state.port.requestCodigoResend).toHaveBeenCalledExactlyOnceWith();
    expect(state.port.cancelVerificacion).toHaveBeenCalledExactlyOnceWith();
    expect(state.port.refreshPortalSesion).toHaveBeenCalledExactlyOnceWith();
    expect(state.port.closePortal).toHaveBeenCalledExactlyOnceWith();
  });
});
