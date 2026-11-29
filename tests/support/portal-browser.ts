import { ApiRequestStatus } from "@/lib/enums/api-request-status";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import type { PortalVerificacionViewState } from "@/lib/types/verificacion/portal-verificacion-browser-state.types";
import type { PortalVerificacionClient } from "@/lib/types/verificacion/portal/portal-verificacion-client.types";
import { PortalVerificacionBrowserState } from "@/lib/verificacion/portal-verificacion-browser-state";
import { vi } from "vitest";

export function createPortalViewResult(step: PortalVerificacionStep) {
  return { status: ApiRequestStatus.DATA, data: { paso: step, csrf: "csrf-prueba" } } as const;
}

export function createPortalBrowserFixture(
  initialUrl = `https://responde.test/?v=${"A".repeat(43)}`,
  initialStep = PortalVerificacionStep.CODIGO,
) {
  const initialResult = createPortalViewResult(initialStep);
  const client = {
    getSesion: vi.fn<PortalVerificacionClient["getSesion"]>().mockResolvedValue(initialResult),
    submitOperation: vi
      .fn<PortalVerificacionClient["submitOperation"]>()
      .mockImplementation(async (operation) =>
        createPortalViewResult(operation === PortalVerificacionOperation.SESSION ? PortalVerificacionStep.DOCUMENTO : initialStep),
      ),
  };
  const viewStates: PortalVerificacionViewState[] = [];
  let currentUrl = initialUrl;
  const replaceUrl = vi.fn((url: string) => {
    currentUrl = new URL(url, currentUrl).href;
  });
  const readUrl = vi.fn(() => currentUrl);
  const completion = Promise.withResolvers<void>();
  const clientState = new PortalVerificacionBrowserState({
    client,
    readUrl,
    replaceUrl,
    notifyViewState: (viewState) => {
      viewStates.push(viewState);
      if (!viewState.loading && (viewState.error || viewState.view?.csrf)) completion.resolve();
    },
  });
  return { clientState, client, viewStates, replaceUrl, readUrl, settled: completion.promise, initialResult };
}
