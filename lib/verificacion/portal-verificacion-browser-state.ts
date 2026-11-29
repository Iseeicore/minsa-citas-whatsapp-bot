import { VERIFICACION_TOKEN_PATTERN } from "@/lib/constants/regex/verificacion";
import { PORTAL_SESION_REQUIRED_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { VERIFICACION_START_PARAMETER, VERIFICACION_START_PATH } from "@/lib/constants/verificacion/enlace";
import {
  PORTAL_INITIAL_STATE,
  PORTAL_PAGE_PATH,
  PORTAL_STEP_BY_OPERATION,
  PORTAL_TERMINAL_ERRORS,
} from "@/lib/constants/verificacion/portal-navigation";
import { ApiRequestStatus } from "@/lib/enums/api-request-status";
import { HttpStatus } from "@/lib/enums/http-status";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import type { ApiResult } from "@/lib/types/api-client.types";
import type {
  PortalVerificacionBrowserStateDependencies,
  PortalVerificacionBrowserStatePort,
  PortalVerificacionViewState,
} from "@/lib/types/verificacion/portal-verificacion-browser-state.types";
import type { PortalDocumentoInput, PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import { isEnumMember } from "@/lib/utils/type-guards";

export class PortalVerificacionBrowserState implements PortalVerificacionBrowserStatePort {
  private active = false;
  private busy = false;
  private viewRevision = 0;
  private inicioToken?: string;
  private csrf?: string;
  private currentRequest?: AbortController;
  private viewState: PortalVerificacionViewState = { ...PORTAL_INITIAL_STATE };

  constructor(private readonly dependencies: PortalVerificacionBrowserStateDependencies) {}

  start(): () => void {
    this.active = true;
    this.viewRevision++;
    const currentUrl = new URL(this.dependencies.readUrl());
    const receivedToken = currentUrl.searchParams.get(VERIFICACION_START_PARAMETER);
    if (receivedToken !== null) {
      this.dependencies.replaceUrl(PORTAL_PAGE_PATH);
      const isValidToken = VERIFICACION_TOKEN_PATTERN.test(receivedToken);
      this.inicioToken = isValidToken ? receivedToken : undefined;
      this.updatePortalViewState({ open: true, view: isValidToken ? undefined : { paso: PortalVerificacionStep.UNAVAILABLE } });
      if (isValidToken) this.scheduleSesionRequest();
    } else if (this.inicioToken || currentUrl.pathname === PORTAL_PAGE_PATH) {
      this.updatePortalViewState({ open: true });
      this.scheduleSesionRequest();
    }
    return () => this.stopPortalRequests();
  }

  private scheduleSesionRequest(): void {
    const viewRevision = this.viewRevision;
    queueMicrotask(() => {
      if (this.active && viewRevision === this.viewRevision) void this.refreshPortalSesion();
    });
  }

  private updatePortalViewState(viewChange: Partial<PortalVerificacionViewState>): void {
    this.viewState = { ...this.viewState, ...viewChange };
    this.dependencies.notifyViewState(this.viewState);
  }

  private applyPortalRequestOutcome(requestOutcome: ApiResult<PortalVerificacionView>): void {
    if (requestOutcome.status === ApiRequestStatus.ERROR) {
      this.showPortalRequestError(requestOutcome);
      return;
    }
    this.csrf = requestOutcome.data.csrf;
    this.updatePortalViewState({ view: requestOutcome.data, error: undefined });
  }

  private showPortalRequestError(requestOutcome: Extract<ApiResult<PortalVerificacionView>, { status: ApiRequestStatus.ERROR }>): void {
    const isTerminalError = isEnumMember(HttpStatus, requestOutcome.httpStatus) && PORTAL_TERMINAL_ERRORS.has(requestOutcome.httpStatus);
    if (isTerminalError) {
      this.inicioToken = undefined;
      this.csrf = undefined;
      this.updatePortalViewState({ error: requestOutcome.message, view: { paso: PortalVerificacionStep.UNAVAILABLE } });
      return;
    }
    const previousView = this.viewState.view ?? { paso: PortalVerificacionStep.UNAVAILABLE };
    const isUnavailableView = requestOutcome.lastData?.paso === PortalVerificacionStep.UNAVAILABLE;
    const availableView = isUnavailableView ? previousView : (requestOutcome.lastData ?? previousView);
    this.updatePortalViewState({ error: requestOutcome.message, view: availableView });
  }

  private async runPortalAction(
    portalAction: (signal: AbortSignal) => Promise<ApiResult<PortalVerificacionView> | undefined>,
  ): Promise<void> {
    if (!this.active || this.busy) return;
    const requestController = new AbortController();
    this.currentRequest = requestController;
    this.busy = true;
    this.updatePortalViewState({ loading: true, error: undefined });
    try {
      const requestOutcome = await portalAction(requestController.signal);
      if (requestOutcome && this.isCurrentRequest(requestController)) this.applyPortalRequestOutcome(requestOutcome);
    } finally {
      this.finishCurrentRequest(requestController);
    }
  }

  private isCurrentRequest(requestController: AbortController): boolean {
    return this.active && !requestController.signal.aborted && this.currentRequest === requestController;
  }

  private finishCurrentRequest(requestController: AbortController): void {
    if (this.currentRequest !== requestController) return;
    this.busy = false;
    if (this.isCurrentRequest(requestController)) this.updatePortalViewState({ loading: false });
  }

  private async ensureSesionBeforeOperation(signal: AbortSignal): Promise<boolean> {
    if (this.csrf) return true;
    if (!this.inicioToken) {
      this.updatePortalViewState({ error: PORTAL_SESION_REQUIRED_TEXT });
      return false;
    }
    const requestOutcome = await this.dependencies.client.submitOperation(
      PortalVerificacionOperation.SESSION,
      { token: this.inicioToken },
      undefined,
      signal,
    );
    if (!this.active || signal.aborted) return false;
    this.applyPortalRequestOutcome(requestOutcome);
    if (requestOutcome.status !== ApiRequestStatus.DATA || !requestOutcome.data.csrf) return false;
    this.inicioToken = undefined;
    return true;
  }

  private submitOperationWithCsrf(operation: PortalVerificacionOperation, operationBody: Record<string, unknown>): Promise<void> {
    return this.runPortalAction(async (signal) => {
      if (!(await this.ensureSesionBeforeOperation(signal))) return undefined;
      const expectedStep = PORTAL_STEP_BY_OPERATION[operation];
      if (expectedStep && this.viewState.view?.paso !== expectedStep) return undefined;
      return this.dependencies.client.submitOperation(operation, operationBody, this.csrf, signal);
    });
  }

  refreshPortalSesion(): Promise<void> {
    if (this.inicioToken && !this.csrf)
      return this.runPortalAction(async (signal) => {
        await this.ensureSesionBeforeOperation(signal);
        return undefined;
      });
    return this.runPortalAction((signal) => this.dependencies.client.getSesion(signal));
  }

  submitDocumentoIdentidad(documentoInput: PortalDocumentoInput): Promise<void> {
    return this.submitOperationWithCsrf(PortalVerificacionOperation.DOCUMENTO, documentoInput);
  }

  submitCodigoIdentidad(codigoInput: string): Promise<void> {
    return this.submitOperationWithCsrf(PortalVerificacionOperation.CODIGO, { codigo: codigoInput });
  }

  requestCodigoResend(): Promise<void> {
    return this.submitOperationWithCsrf(PortalVerificacionOperation.RESEND, {});
  }

  cancelVerificacion(): Promise<void> {
    return this.submitOperationWithCsrf(PortalVerificacionOperation.CANCEL, {});
  }

  closePortal(): void {
    this.updatePortalViewState({ ...PORTAL_INITIAL_STATE, view: undefined, error: undefined });
    this.dependencies.replaceUrl(VERIFICACION_START_PATH);
    this.inicioToken = undefined;
    this.stopPortalRequests();
  }

  private stopPortalRequests(): void {
    this.active = false;
    this.viewRevision++;
    this.busy = false;
    this.currentRequest?.abort();
    this.currentRequest = undefined;
    this.csrf = undefined;
    this.viewState = { ...PORTAL_INITIAL_STATE };
  }
}
