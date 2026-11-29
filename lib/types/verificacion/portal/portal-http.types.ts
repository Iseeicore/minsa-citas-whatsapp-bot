import type { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import type { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import type { VerificacionLimitOutcome } from "@/lib/types/verificacion/limites-verificacion.types";
import type { PortalVerificacionConfig, PortalVerificacionService } from "@/lib/types/verificacion/portal/portal-verificacion.types";
import type { PortalDocumentoInput } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import type { NextResponse } from "next/server";

export interface PortalVerificacionGuard {
  findSesionTokenCookie(request: Request): string | undefined;
  assertPortalOriginJson(request: Request): void;
  requireSesionCsrf(request: Request): string;
  parseInicioExchange(body: unknown): { token: string; hash: string };
  parseDocumentoInput(body: unknown): PortalDocumentoInput;
  parseCodigoInput(body: unknown): string;
  assertEmptyInput(body: unknown): void;
}

export type PortalVerificacionHttpDeps = {
  config: PortalVerificacionConfig;
  service: PortalVerificacionService;
  isEnabled(): boolean;
  now(): Date;
  reserveLimit(scope: AmbitoLimiteVerificacion, accessHash: string): Promise<VerificacionLimitOutcome>;
  security: PortalVerificacionGuard;
  crypto: Pick<VerificacionCryptoProvider, "hashVerificacionToken">;
};

export interface PortalVerificacionHttp {
  getSesion(request: Request): Promise<NextResponse>;
  postOperacion(request: Request, operation: PortalVerificacionOperation): Promise<NextResponse>;
}
