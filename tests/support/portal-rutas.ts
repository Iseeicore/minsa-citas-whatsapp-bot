import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { createPortalVerificacionHttp } from "@/lib/http/portal-verificacion";
import { createPortalVerificacionGuard } from "@/lib/security/portal-verificacion-guard";
import type { PortalVerificacionHttpDeps } from "@/lib/types/verificacion/portal/portal-http.types";
import { createPortalVerificacionService } from "@/lib/verificacion/portal-verificacion-service";
import { createPortalFixture, TOKEN_INICIO_PORTAL } from "@/tests/support/portal-verificacion";

export function createPortalHttpFixture(
  prepared: Pick<ReturnType<typeof createPortalFixture>, "dependencies" | "crypto">,
  overrides: Partial<PortalVerificacionHttpDeps> = {},
) {
  const dependencies = prepared.dependencies;
  return createPortalVerificacionHttp({
    config: dependencies.config,
    isEnabled: dependencies.isEnabled,
    now: dependencies.now,
    service: createPortalVerificacionService(dependencies),
    crypto: dependencies.crypto,
    security: createPortalVerificacionGuard({ origin: dependencies.config.origen, crypto: prepared.crypto }),
    reserveLimit: async () => ({ permitido: true, reintentarEn: new Date("2026-11-26T20:01:00Z") }),
    ...overrides,
  });
}

export function createPortalRouteFixture() {
  const prepared = createPortalFixture();
  const service = createPortalVerificacionService(prepared.dependencies);
  const http = createPortalHttpFixture(prepared, { service });
  return {
    ...prepared,
    service,
    http,
    get csrf() {
      return prepared.dependencies.crypto.createSesionCsrf(prepared.tokenSesion());
    },
    get cookie() {
      return `minsa_verificacion_web=${prepared.tokenSesion()}`;
    },
    exchange: () => service.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL),
  };
}

export function createPortalRouteRequest(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://responde.example.test/api/verificacion/${path}`, {
    method: "POST",
    headers: { Origin: "https://responde.example.test", "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

export function createPortalCookieHeaders(prepared: Pick<ReturnType<typeof createPortalFixture>, "dependencies" | "tokenSesion">) {
  return {
    Cookie: `minsa_verificacion_web=${prepared.tokenSesion()}`,
    "X-CSRF-Token": prepared.dependencies.crypto.createSesionCsrf(prepared.tokenSesion()),
  };
}

export function createVerificacionLimitOutcome(allowed = true) {
  return { permitido: allowed, reintentarEn: new Date("2026-11-26T20:01:00Z") };
}

export function exchangePortalSesion(http: Pick<ReturnType<typeof createPortalHttpFixture>, "postOperacion">) {
  return http.postOperacion(
    createPortalRouteRequest(PortalVerificacionOperation.SESSION, { token: TOKEN_INICIO_PORTAL }),
    PortalVerificacionOperation.SESSION,
  );
}
